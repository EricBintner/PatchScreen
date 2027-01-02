#define __STDC_WANT_LIB_EXT1__ 1
#import <Cocoa/Cocoa.h>
#ifdef PATCHSCREEN_USE_SPARKLE
#import <Sparkle/Sparkle.h>
#endif
#include <arpa/inet.h>
#include <dispatch/dispatch.h>
#include <errno.h>
#include <fcntl.h>
#include <libgen.h>
#include <limits.h>
#include <mach-o/dyld.h>
#include <netinet/in.h>
#include <signal.h>
#include <spawn.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/wait.h>
#include <unistd.h>

extern char **environ;

@class PatchScreenAppDelegate;

static volatile sig_atomic_t g_child_pid = 0;
static volatile sig_atomic_t g_stop_requested = 0;
static char g_patchscreen_bin[PATH_MAX];
static PatchScreenAppDelegate *g_app_delegate = nil;
static dispatch_source_t g_sigint_src = nil;
static dispatch_source_t g_sigterm_src = nil;
static dispatch_source_t g_proc_src = nil;

static int hub_port_is_listening(unsigned short port) {
    int fd = socket(AF_INET, SOCK_STREAM, 0);
    if (fd < 0) {
        return 0;
    }
    struct sockaddr_in addr;
    memset(&addr, 0, sizeof(addr));
    addr.sin_family = AF_INET;
    addr.sin_port = htons(port);
    addr.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
    int ok = (connect(fd, (struct sockaddr *)&addr, sizeof(addr)) == 0);
    close(fd);
    return ok;
}

static void get_log_dir_path(char *out_dir, size_t out_cap) {
    if (!out_dir || out_cap == 0) {
        return;
    }
    out_dir[0] = '\0';
    const char *home = getenv("HOME");
    if (!home || !home[0]) {
        return;
    }
    int n = snprintf(out_dir, out_cap, "%s/Library/Logs/PatchScreen", home);
    if (n < 0 || (size_t)n >= out_cap) {
        out_dir[0] = '\0';
    }
}

static void redirect_logs_if_gui_launch(void) {
    if (isatty(STDERR_FILENO)) {
        return;
    }
    char log_dir[PATH_MAX];
    char log_file[PATH_MAX];
    get_log_dir_path(log_dir, sizeof(log_dir));
    if (!log_dir[0]) {
        return;
    }
    (void)mkdir(log_dir, 0700);
    int n = snprintf(log_file, sizeof(log_file), "%s/hub.log", log_dir);
    if (n < 0 || (size_t)n >= sizeof(log_file)) {
        return;
    }
    int fd = open(log_file, O_CREAT | O_WRONLY | O_APPEND | O_NOFOLLOW | O_CLOEXEC, 0600);
    if (fd >= 0) {
        dup2(fd, STDOUT_FILENO);
        dup2(fd, STDERR_FILENO);
        if (fd > STDERR_FILENO) {
            close(fd);
        }
    }
}

/* Spawns `patchscreen token --url --verify-hub --port 48100` directly via posix_spawn (ZERO
 * /bin/sh). `--verify-hub` makes the CLI challenge the listener on :48100 to prove it holds the
 * Hub token; it prints no URL and exits non-zero when the listener cannot, so this returns 0
 * whenever something other than our Hub (or nothing) is on the port. */
static int capture_pairing_url(const char *patchscreen_bin, char *out_url, size_t out_cap) {
    if (!out_url || out_cap == 0) {
        return 0;
    }
    out_url[0] = '\0';

    int pipefd[2];
    if (pipe(pipefd) != 0) {
        return 0;
    }

    posix_spawn_file_actions_t actions;
    if (posix_spawn_file_actions_init(&actions) != 0) {
        close(pipefd[0]);
        close(pipefd[1]);
        return 0;
    }
    posix_spawn_file_actions_addclose(&actions, pipefd[0]);
    posix_spawn_file_actions_adddup2(&actions, pipefd[1], STDOUT_FILENO);
    posix_spawn_file_actions_addclose(&actions, pipefd[1]);

    char *tok_argv[] = {
        (char *)patchscreen_bin,
        "token",
        "--url",
        "--verify-hub",
        "--port",
        "48100",
        NULL
    };

    pid_t pid = 0;
    int rc = posix_spawn(&pid, patchscreen_bin, &actions, NULL, tok_argv, environ);
    posix_spawn_file_actions_destroy(&actions);
    close(pipefd[1]);

    if (rc != 0) {
        close(pipefd[0]);
        return 0;
    }

    size_t total = 0;
    while (total + 1 < out_cap) {
        ssize_t n = read(pipefd[0], out_url + total, out_cap - 1 - total);
        if (n > 0) {
            total += (size_t)n;
        } else if (n == 0) {
            break;
        } else if (errno != EINTR) {
            break;
        }
    }
    out_url[total] = '\0';
    close(pipefd[0]);

    int status = 0;
    while (waitpid(pid, &status, 0) < 0 && errno == EINTR) {}

    while (total > 0 && (out_url[total - 1] == '\n' || out_url[total - 1] == '\r')) {
        out_url[--total] = '\0';
    }
    return (total > 0 && WIFEXITED(status) && WEXITSTATUS(status) == 0);
}

static int is_valid_local_pairing_url(const char *url) {
    static const char prefix[] = "http://127.0.0.1:48100/";
    if (!url || strncmp(url, prefix, sizeof(prefix) - 1) != 0) {
        return 0;
    }
    for (const unsigned char *p = (const unsigned char *)url; *p != '\0'; ++p) {
        if (*p <= 0x20 || *p == 0x7F) {
            return 0;
        }
    }
    return 1;
}

/* Opens a verified local pairing URL via NSWorkspace in GUI mode (avoiding exposing the
 * `#token=` secret in `/usr/bin/open` argv), falling back to `/usr/bin/open` only in headless
 * TTY mode. */
static void open_browser_url(const char *url) {
    if (!is_valid_local_pairing_url(url)) {
        fprintf(stderr, "[PatchScreen] refusing to open unexpected pairing URL\n");
        return;
    }
    const char *no_gui = getenv("PATCHSCREEN_LAUNCHER_NO_GUI");
    int headless = (isatty(STDERR_FILENO) || (no_gui && no_gui[0] == '1'));
    if (!headless) {
        @autoreleasepool {
            NSString *urlStr = [NSString stringWithUTF8String:url];
            NSURL *nsUrl = urlStr ? [NSURL URLWithString:urlStr] : nil;
            if (nsUrl && [[NSWorkspace sharedWorkspace] openURL:nsUrl]) {
                return;
            }
        }
    }
    char *open_argv[] = {
        "/usr/bin/open",
        (char *)url,
        NULL
    };
    pid_t pid = 0;
    if (posix_spawn(&pid, "/usr/bin/open", NULL, NULL, open_argv, environ) == 0) {
        int status = 0;
        while (waitpid(pid, &status, 0) < 0 && errno == EINTR) {}
    }
}

/* Tells the user why no browser page opened. Anything may bind 127.0.0.1:48100, and a page
 * served from that origin can read the pairing token (from the URL fragment, or from what an
 * earlier pairing left in the browser's storage), so the launcher never sends the browser to a
 * listener that has not proved it is the Hub. */
static void warn_hub_not_verified(void) {
    fprintf(stderr,
            "[PatchScreen] the listener on 127.0.0.1:48100 did not prove it is this PatchScreen Hub; "
            "not opening the browser\n");
    const char *no_gui = getenv("PATCHSCREEN_LAUNCHER_NO_GUI");
    if (isatty(STDERR_FILENO) || (no_gui && no_gui[0] == '1')) {
        return;
    }
    @autoreleasepool {
        [NSApplication sharedApplication];
        [NSApp activateIgnoringOtherApps:YES];
        NSAlert *alert = [[NSAlert alloc] init];
        alert.alertStyle = NSAlertStyleWarning;
        alert.messageText = @"PatchScreen couldn't confirm its Hub on port 48100";
        alert.informativeText =
            @"The Hub may still be starting, or another program is using port 48100. "
            @"PatchScreen did not open the browser, so your pairing token stays private.\n\n"
            @"Wait a few seconds and choose Open PatchScreen again. If this keeps happening, quit "
            @"the other program using port 48100 and relaunch PatchScreen.";
        [alert addButtonWithTitle:@"OK"];
        [alert runModal];
    }
}

/* Opens the pairing URL only when the listener on :48100 proves it is our Hub. Returns 1 if a
 * page was opened. */
static int open_authenticated_hub_in_browser(const char *patchscreen_bin) {
    char url[1024];
    int ok = 0;
    if (capture_pairing_url(patchscreen_bin, url, sizeof(url)) && is_valid_local_pairing_url(url)) {
        open_browser_url(url);
        ok = 1;
    }
    (void)memset_s(url, sizeof(url), 0, sizeof(url));
    if (ok) {
        return 1;
    }
    warn_hub_not_verified();
    return 0;
}

/* Gracefully stops the supervised `patchscreen hub` child via SIGINT -> SIGTERM -> SIGKILL. */
static void terminate_hub_child(void) {
    pid_t pid = (pid_t)g_child_pid;
    if (pid <= 0) {
        return;
    }
    g_child_pid = 0;

    int status = 0;
    pid_t r = waitpid(pid, &status, WNOHANG);
    if (r == pid || (r < 0 && errno == ECHILD)) {
        return;
    }

    /* Send SIGINT first so tokio::signal::ctrl_c() performs graceful Axum/mDNS/SQLite shutdown. */
    kill(pid, SIGINT);
    for (int i = 0; i < 60; ++i) {
        usleep(25000);
        r = waitpid(pid, &status, WNOHANG);
        if (r == pid || (r < 0 && errno == ECHILD)) {
            return;
        }
    }

    kill(pid, SIGTERM);
    for (int i = 0; i < 20; ++i) {
        usleep(25000);
        r = waitpid(pid, &status, WNOHANG);
        if (r == pid || (r < 0 && errno == ECHILD)) {
            return;
        }
    }

    kill(pid, SIGKILL);
    while (waitpid(pid, &status, 0) < 0 && errno == EINTR) {}
}

static void tty_signal_handler(int sig) {
    (void)sig;
    /* Only set the async-signal-safe flag; `waitpid` (installed without SA_RESTART) returns EINTR
     * immediately and the main loop calls `terminate_hub_child()` safely without a PID-reuse race. */
    g_stop_requested = 1;
}

#ifdef PATCHSCREEN_USE_SPARKLE
@interface PatchScreenAppDelegate : NSObject <NSApplicationDelegate, NSMenuItemValidation, SPUUpdaterDelegate>
@property (nonatomic, strong) SPUStandardUpdaterController *updaterController;
#else
@interface PatchScreenAppDelegate : NSObject <NSApplicationDelegate, NSMenuItemValidation>
#endif
@property (nonatomic, strong) NSStatusItem *statusItem;
@end

@implementation PatchScreenAppDelegate

#ifdef PATCHSCREEN_USE_SPARKLE
/* Only initialize Sparkle inside a real .app bundle with a valid HTTPS feed URL
 * and a non-placeholder 32-byte base64 Ed25519 public key (44 chars ending in '=').
 * Prevents blocking "Unable to Check For Updates" error sheets at launch. */
- (BOOL)isSparkleConfigured {
    NSBundle *bundle = [NSBundle mainBundle];
    NSString *ext = bundle.bundleURL.pathExtension;
    if (!ext || ![ext isEqualToString:@"app"]) {
        NSLog(@"Sparkle: not running inside a .app bundle — updater disabled");
        return NO;
    }

    id rawFeed = [bundle objectForInfoDictionaryKey:@"SUFeedURL"];
    id rawKey = [bundle objectForInfoDictionaryKey:@"SUPublicEDKey"];
    if (![rawFeed isKindOfClass:[NSString class]] || ![rawKey isKindOfClass:[NSString class]]) {
        NSLog(@"Sparkle: update feed not configured — updater disabled");
        return NO;
    }

    NSCharacterSet *ws = [NSCharacterSet whitespaceAndNewlineCharacterSet];
    NSString *feedURL = [(NSString *)rawFeed stringByTrimmingCharactersInSet:ws];
    if (feedURL.length == 0 || ![feedURL hasPrefix:@"https://"]) {
        NSLog(@"Sparkle: SUFeedURL invalid — updater disabled");
        return NO;
    }

    NSString *edKey = [(NSString *)rawKey stringByTrimmingCharactersInSet:ws];
    if (edKey.length != 44 || ![edKey hasSuffix:@"="] ||
        [[edKey uppercaseString] containsString:@"REPLACE_WITH"]) {
        NSLog(@"Sparkle: SUPublicEDKey missing or placeholder — updater disabled");
        return NO;
    }

    return YES;
}

- (BOOL)isUpdaterReady {
    return (self.updaterController != nil);
}
#else
- (BOOL)isUpdaterReady {
    return NO;
}
#endif

- (void)setupMainMenu {
    NSMenu *mainMenu = [[NSMenu alloc] init];

    NSMenuItem *appMenuItem = [[NSMenuItem alloc] init];
    [mainMenu addItem:appMenuItem];

    NSMenu *appMenu = [[NSMenu alloc] initWithTitle:@"PatchScreen"];
    appMenu.autoenablesItems = NO;

    NSMenuItem *aboutItem = [[NSMenuItem alloc] initWithTitle:@"About PatchScreen"
                                                       action:@selector(showAbout:)
                                                keyEquivalent:@""];
    aboutItem.target = self;
    [appMenu addItem:aboutItem];

    NSMenuItem *updateItem = [[NSMenuItem alloc] initWithTitle:@"Check for Updates\u2026"
                                                        action:@selector(checkForUpdates:)
                                                 keyEquivalent:@""];
    updateItem.target = self;
    updateItem.enabled = [self isUpdaterReady];
    [appMenu addItem:updateItem];

    [appMenu addItem:[NSMenuItem separatorItem]];

    NSMenuItem *openItem = [[NSMenuItem alloc] initWithTitle:@"Open PatchScreen in Browser"
                                                      action:@selector(openInBrowser:)
                                               keyEquivalent:@"o"];
    openItem.target = self;
    [appMenu addItem:openItem];

    NSMenuItem *logsItem = [[NSMenuItem alloc] initWithTitle:@"Open Logs Folder"
                                                      action:@selector(openLogsFolder:)
                                               keyEquivalent:@""];
    logsItem.target = self;
    [appMenu addItem:logsItem];

    [appMenu addItem:[NSMenuItem separatorItem]];

    NSMenuItem *quitItem = [[NSMenuItem alloc] initWithTitle:@"Quit PatchScreen"
                                                      action:@selector(quitApp:)
                                               keyEquivalent:@"q"];
    quitItem.target = self;
    [appMenu addItem:quitItem];

    appMenuItem.submenu = appMenu;
    [NSApp setMainMenu:mainMenu];
}

- (void)setupStatusItem {
    NSStatusItem *item = [[NSStatusBar systemStatusBar] statusItemWithLength:NSVariableStatusItemLength];
    if (item.button) {
        item.button.title = @"PS";
        item.button.toolTip = @"PatchScreen Hub (:48100)";
    }

    NSMenu *menu = [[NSMenu alloc] initWithTitle:@"PatchScreen"];
    menu.autoenablesItems = NO;

    NSMenuItem *statusLine = [[NSMenuItem alloc] initWithTitle:@"PatchScreen Hub (:48100)"
                                                        action:nil
                                                 keyEquivalent:@""];
    statusLine.enabled = NO;
    [menu addItem:statusLine];

    NSMenuItem *openItem = [[NSMenuItem alloc] initWithTitle:@"Open PatchScreen in Browser"
                                                      action:@selector(openInBrowser:)
                                               keyEquivalent:@""];
    openItem.target = self;
    [menu addItem:openItem];

    NSMenuItem *logsItem = [[NSMenuItem alloc] initWithTitle:@"Open Logs Folder"
                                                      action:@selector(openLogsFolder:)
                                               keyEquivalent:@""];
    logsItem.target = self;
    [menu addItem:logsItem];

    [menu addItem:[NSMenuItem separatorItem]];

    NSMenuItem *aboutItem = [[NSMenuItem alloc] initWithTitle:@"About PatchScreen"
                                                       action:@selector(showAbout:)
                                                keyEquivalent:@""];
    aboutItem.target = self;
    [menu addItem:aboutItem];

    NSMenuItem *updateItem = [[NSMenuItem alloc] initWithTitle:@"Check for Updates\u2026"
                                                        action:@selector(checkForUpdates:)
                                                 keyEquivalent:@""];
    updateItem.target = self;
    updateItem.enabled = [self isUpdaterReady];
    [menu addItem:updateItem];

    NSMenuItem *quitItem = [[NSMenuItem alloc] initWithTitle:@"Quit PatchScreen"
                                                      action:@selector(quitApp:)
                                               keyEquivalent:@"q"];
    quitItem.target = self;
    [menu addItem:quitItem];

    item.menu = menu;
    self.statusItem = item;
}

- (BOOL)validateMenuItem:(NSMenuItem *)menuItem {
    if (menuItem.action == @selector(checkForUpdates:)) {
        return [self isUpdaterReady];
    }
    return menuItem.enabled;
}

- (void)openInBrowser:(id)sender {
    (void)sender;
    open_authenticated_hub_in_browser(g_patchscreen_bin);
}

- (void)openLogsFolder:(id)sender {
    (void)sender;
    char log_dir[PATH_MAX];
    get_log_dir_path(log_dir, sizeof(log_dir));
    if (!log_dir[0]) {
        return;
    }
    mkdir(log_dir, 0700);
    NSString *path = [NSString stringWithUTF8String:log_dir];
    if (path) {
        [[NSWorkspace sharedWorkspace] openURL:[NSURL fileURLWithPath:path isDirectory:YES]];
    }
}

- (void)showAbout:(id)sender {
    (void)sender;
    NSBundle *bundle = [NSBundle mainBundle];
    NSString *shortVer = [bundle objectForInfoDictionaryKey:@"CFBundleShortVersionString"];
    NSString *buildVer = [bundle objectForInfoDictionaryKey:@"CFBundleVersion"];
    if (![shortVer isKindOfClass:[NSString class]]) {
        shortVer = @"dev";
    }
    if (![buildVer isKindOfClass:[NSString class]]) {
        buildVer = @"-";
    }

    NSAlert *alert = [[NSAlert alloc] init];
    alert.alertStyle = NSAlertStyleInformational;
    alert.messageText = @"PatchScreen";
    alert.informativeText = [NSString stringWithFormat:
        @"Version %@ (%@)\nLocal Hardware Synth Hub (:48100)\n\nMIT OR Apache-2.0",
        shortVer, buildVer];
    [alert addButtonWithTitle:@"OK"];
    [NSApp activateIgnoringOtherApps:YES];
    [alert runModal];
}

- (void)checkForUpdates:(id)sender {
    (void)sender;
#ifdef PATCHSCREEN_USE_SPARKLE
    if (self.updaterController) {
        [self.updaterController checkForUpdates:sender];
    }
#endif
}

- (void)quitApp:(id)sender {
    (void)sender;
    [NSApp terminate:nil];
}

- (void)applicationDidFinishLaunching:(NSNotification *)notification {
    (void)notification;
    NSBundle *bundle = [NSBundle mainBundle];
    NSString *shortVer = [bundle objectForInfoDictionaryKey:@"CFBundleShortVersionString"] ?: @"dev";
    NSString *buildVer = [bundle objectForInfoDictionaryKey:@"CFBundleVersion"] ?: @"-";
    NSLog(@"Launch: PatchScreen %@ (%@), macOS %@",
          shortVer, buildVer, [[NSProcessInfo processInfo] operatingSystemVersionString]);

#ifdef PATCHSCREEN_USE_SPARKLE
    if ([self isSparkleConfigured]) {
        self.updaterController =
            [[SPUStandardUpdaterController alloc] initWithStartingUpdater:YES
                                                          updaterDelegate:self
                                                       userDriverDelegate:nil];
    }
#endif

    [self setupMainMenu];
    [self setupStatusItem];
}

#ifdef PATCHSCREEN_USE_SPARKLE
#pragma mark - SPUUpdaterDelegate

- (void)updater:(SPUUpdater *)updater didFinishLoadingAppcast:(SUAppcast *)appcast {
    (void)updater;
    (void)appcast;
    NSLog(@"Sparkle: Appcast loaded successfully");
}

- (void)updater:(SPUUpdater *)updater didFindValidUpdate:(SUAppcastItem *)item {
    (void)updater;
    NSLog(@"Sparkle: Found valid update %@ (%@)", item.displayVersionString, item.versionString);
}

- (void)updaterDidNotFindUpdate:(SPUUpdater *)updater error:(NSError *)error {
    (void)updater;
    (void)error;
    NSLog(@"Sparkle: No updates available");
}

- (void)updater:(SPUUpdater *)updater didAbortWithError:(NSError *)error {
    (void)updater;
    NSLog(@"Sparkle: Update check aborted: %@", error.localizedDescription);
}

- (void)updaterWillRelaunchApplication:(SPUUpdater *)updater {
    (void)updater;
    NSLog(@"Sparkle: Stopping Hub child before relaunch");
    terminate_hub_child();
}
#endif

- (BOOL)applicationShouldHandleReopen:(NSApplication *)sender hasVisibleWindows:(BOOL)flag {
    (void)sender;
    (void)flag;
    open_authenticated_hub_in_browser(g_patchscreen_bin);
    return NO;
}

- (NSApplicationTerminateReply)applicationShouldTerminate:(NSApplication *)sender {
    (void)sender;
    terminate_hub_child();
    return NSTerminateNow;
}

- (void)applicationWillTerminate:(NSNotification *)notification {
    (void)notification;
    terminate_hub_child();
}

@end

int main(int argc, char **argv) {
    char exe_buf[PATH_MAX];
    uint32_t exe_size = (uint32_t)sizeof(exe_buf);
    if (_NSGetExecutablePath(exe_buf, &exe_size) != 0) {
        fprintf(stderr, "[PatchScreen] failed to resolve executable path\n");
        return 1;
    }

    char resolved_exe[PATH_MAX];
    if (!realpath(exe_buf, resolved_exe)) {
        strncpy(resolved_exe, exe_buf, sizeof(resolved_exe) - 1);
        resolved_exe[sizeof(resolved_exe) - 1] = '\0';
    }

    char dir_copy[PATH_MAX];
    strncpy(dir_copy, resolved_exe, sizeof(dir_copy) - 1);
    dir_copy[sizeof(dir_copy) - 1] = '\0';
    char *macos_dir = dirname(dir_copy);

    char resources_dir[PATH_MAX];
    char ui_dir[PATH_MAX];
    char profiles_dir[PATH_MAX];
    int n_bin = snprintf(g_patchscreen_bin, sizeof(g_patchscreen_bin), "%s/patchscreen-hub", macos_dir);
    int n_res = snprintf(resources_dir, sizeof(resources_dir), "%s/../Resources", macos_dir);
    if (n_bin < 0 || (size_t)n_bin >= sizeof(g_patchscreen_bin) ||
        n_res < 0 || (size_t)n_res >= sizeof(resources_dir)) {
        fprintf(stderr, "[PatchScreen] bundle path exceeds PATH_MAX\n");
        return 1;
    }
    int n_ui = snprintf(ui_dir, sizeof(ui_dir), "%s/ui", resources_dir);
    int n_prof = snprintf(profiles_dir, sizeof(profiles_dir), "%s/profiles", resources_dir);
    if (n_ui < 0 || (size_t)n_ui >= sizeof(ui_dir) ||
        n_prof < 0 || (size_t)n_prof >= sizeof(profiles_dir)) {
        fprintf(stderr, "[PatchScreen] resource path exceeds PATH_MAX\n");
        return 1;
    }

    /* Ignore macOS LaunchServices legacy `-psn_*` argument; forward genuine CLI subcommands. */
    int has_cli_args = (argc > 1 && !(argc == 2 && strncmp(argv[1], "-psn_", 5) == 0));
    if (has_cli_args) {
        char cwd_buf[PATH_MAX];
        if (getcwd(cwd_buf, sizeof(cwd_buf)) && strcmp(cwd_buf, "/") == 0) {
            (void)chdir(resources_dir);
        }
        argv[0] = g_patchscreen_bin;
        execv(g_patchscreen_bin, argv);
        perror("[PatchScreen] execv patchscreen failed");
        return 1;
    }

    redirect_logs_if_gui_launch();
    (void)chdir(resources_dir);

    /* If something already listens on 127.0.0.1:48100, open the pairing URL only once it has
     * proved it is our Hub, then exit. A listener that cannot prove it gets no browser visit and
     * no token; starting a second Hub would fail to bind anyway, so report and exit. */
    if (hub_port_is_listening(48100)) {
        return open_authenticated_hub_in_browser(g_patchscreen_bin) ? 0 : 1;
    }

    char *hub_argv[] = {
        g_patchscreen_bin,
        "hub",
        "--port",
        "48100",
        "--ui-dir",
        ui_dir,
        "--profiles-dir",
        profiles_dir,
        "--open",
        NULL
    };

    pid_t child = 0;
    int spawn_rc = posix_spawn(&child, g_patchscreen_bin, NULL, NULL, hub_argv, environ);
    if (spawn_rc != 0) {
        fprintf(stderr, "[PatchScreen] posix_spawn patchscreen hub failed: %s\n", strerror(spawn_rc));
        return 1;
    }
    g_child_pid = child;

    const char *no_gui = getenv("PATCHSCREEN_LAUNCHER_NO_GUI");
    if (isatty(STDERR_FILENO) || (no_gui && no_gui[0] == '1')) {
        struct sigaction sa;
        memset(&sa, 0, sizeof(sa));
        sa.sa_handler = tty_signal_handler;
        sigemptyset(&sa.sa_mask);
        sa.sa_flags = 0;
        sigaction(SIGINT, &sa, NULL);
        sigaction(SIGTERM, &sa, NULL);

        sigset_t term_mask;
        sigemptyset(&term_mask);
        sigaddset(&term_mask, SIGINT);
        sigaddset(&term_mask, SIGTERM);

        int status = 0;
        for (;;) {
            if (g_stop_requested) {
                sigprocmask(SIG_BLOCK, &term_mask, NULL);
                terminate_hub_child();
                sigprocmask(SIG_UNBLOCK, &term_mask, NULL);
                return 0;
            }
            pid_t w = waitpid(child, &status, 0);
            if (w < 0) {
                if (errno == EINTR) {
                    continue;
                }
                break;
            }
            sigprocmask(SIG_BLOCK, &term_mask, NULL);
            g_child_pid = 0;
            sigprocmask(SIG_UNBLOCK, &term_mask, NULL);
            return WIFEXITED(status) ? WEXITSTATUS(status) : 0;
        }
        sigprocmask(SIG_BLOCK, &term_mask, NULL);
        g_child_pid = 0;
        sigprocmask(SIG_UNBLOCK, &term_mask, NULL);
        return 0;
    }

    @autoreleasepool {
        NSApplication *app = [NSApplication sharedApplication];
        [app setActivationPolicy:NSApplicationActivationPolicyRegular];
        /* Retain delegate and dispatch sources in static globals so `-O2 -fobjc-arc` never
         * releases weak `app.delegate` or active dispatch sources before `[app run]` completes. */
        g_app_delegate = [[PatchScreenAppDelegate alloc] init];
        [app setDelegate:g_app_delegate];

        signal(SIGINT, SIG_IGN);
        signal(SIGTERM, SIG_IGN);
        dispatch_queue_t main_q = dispatch_get_main_queue();

        g_sigint_src = dispatch_source_create(DISPATCH_SOURCE_TYPE_SIGNAL, SIGINT, 0, main_q);
        if (g_sigint_src) {
            dispatch_source_set_event_handler(g_sigint_src, ^{
                terminate_hub_child();
                [app terminate:nil];
            });
            dispatch_resume(g_sigint_src);
        }

        g_sigterm_src = dispatch_source_create(DISPATCH_SOURCE_TYPE_SIGNAL, SIGTERM, 0, main_q);
        if (g_sigterm_src) {
            dispatch_source_set_event_handler(g_sigterm_src, ^{
                terminate_hub_child();
                [app terminate:nil];
            });
            dispatch_resume(g_sigterm_src);
        }

        g_proc_src = dispatch_source_create(
            DISPATCH_SOURCE_TYPE_PROC, (uintptr_t)child, DISPATCH_PROC_EXIT, main_q);
        if (g_proc_src) {
            dispatch_source_set_event_handler(g_proc_src, ^{
                int st = 0;
                (void)waitpid(child, &st, WNOHANG);
                g_child_pid = 0;
                [app terminate:nil];
            });
            dispatch_resume(g_proc_src);
        }

        /* Catch immediate child exit (or failed DISPATCH_SOURCE_TYPE_PROC creation) so the
         * launcher does not stay alive as an orphaned menu-bar icon with a dead Hub. */
        int early_st = 0;
        pid_t early_r = waitpid(child, &early_st, WNOHANG);
        if (!g_proc_src || early_r == child || (early_r < 0 && errno == ECHILD)) {
            if (early_r == child || (early_r < 0 && errno == ECHILD)) {
                g_child_pid = 0;
            }
            if (g_sigint_src) { dispatch_source_cancel(g_sigint_src); g_sigint_src = nil; }
            if (g_sigterm_src) { dispatch_source_cancel(g_sigterm_src); g_sigterm_src = nil; }
            if (g_proc_src) { dispatch_source_cancel(g_proc_src); g_proc_src = nil; }
            terminate_hub_child();
            return (early_r == child && WIFEXITED(early_st)) ? WEXITSTATUS(early_st) : 1;
        }

        [app run];

        if (g_sigint_src) { dispatch_source_cancel(g_sigint_src); g_sigint_src = nil; }
        if (g_sigterm_src) { dispatch_source_cancel(g_sigterm_src); g_sigterm_src = nil; }
        if (g_proc_src) { dispatch_source_cancel(g_proc_src); g_proc_src = nil; }
        [app setDelegate:nil];
        g_app_delegate = nil;
    }
    terminate_hub_child();
    return 0;
}
