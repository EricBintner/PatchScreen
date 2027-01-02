//! mDNS / Bonjour advertisement (`_patchscreen._tcp.local.`, TXT `v=0.1`) via `mdns-sd v0.23.0`.

use std::net::IpAddr;

use mdns_sd::{ServiceDaemon, ServiceInfo};
use patchscreen_core::wire::WIRE_VERSION;

pub const MDNS_SERVICE_TYPE: &str = "_patchscreen._tcp.local.";

/// Active mDNS advertisement handle; shuts down cleanly on drop.
pub struct MdnsAdvertiser {
    daemon: Option<ServiceDaemon>,
}

impl MdnsAdvertiser {
    /// Starts advertising `_patchscreen._tcp.local.` with TXT `v=0.1`.
    /// Uses automatic interface-IP discovery only when `bind_ip` is unspecified (`0.0.0.0`/`::`);
    /// explicit LAN binds advertise only the bound IP address.
    /// Logs a warning and returns a no-op handle if mDNS binding fails (e.g., restricted sandbox).
    pub fn start(hub_id: &str, hostname: &str, bind_ip: IpAddr, port: u16) -> Self {
        let daemon = match ServiceDaemon::new() {
            Ok(d) => d,
            Err(err) => {
                eprintln!("[mdns] disabled (daemon init failed): {err}");
                return Self { daemon: None };
            }
        };

        let host_fqdn = if hostname.ends_with(".local.") {
            hostname.to_string()
        } else if hostname.ends_with(".local") {
            format!("{hostname}.")
        } else {
            format!("{hostname}.local.")
        };

        let props = [("v", WIRE_VERSION), ("hub_id", hub_id)];
        let ip_str = if bind_ip.is_unspecified() {
            String::new()
        } else {
            bind_ip.to_string()
        };
        match ServiceInfo::new(
            MDNS_SERVICE_TYPE,
            hub_id,
            &host_fqdn,
            ip_str.as_str(),
            port,
            &props[..],
        ) {
            Ok(info) => {
                let info = if bind_ip.is_unspecified() {
                    info.enable_addr_auto()
                } else {
                    info
                };
                if let Err(err) = daemon.register(info) {
                    eprintln!("[mdns] register failed: {err}");
                    let _ = daemon.shutdown();
                    return Self { daemon: None };
                }
                eprintln!("[mdns] advertising {MDNS_SERVICE_TYPE} on port {port} (v={WIRE_VERSION})");
                Self {
                    daemon: Some(daemon),
                }
            }
            Err(err) => {
                eprintln!("[mdns] service info failed: {err}");
                let _ = daemon.shutdown();
                Self { daemon: None }
            }
        }
    }

    pub fn disabled() -> Self {
        Self { daemon: None }
    }

    pub fn is_active(&self) -> bool {
        self.daemon.is_some()
    }
}

impl Drop for MdnsAdvertiser {
    fn drop(&mut self) {
        if let Some(daemon) = self.daemon.take() {
            let _ = daemon.shutdown();
        }
    }
}
