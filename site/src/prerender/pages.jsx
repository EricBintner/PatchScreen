import App from '../App.jsx';
import SetupApp from '../SetupApp.jsx';
import NotFoundApp from '../NotFoundApp.jsx';

export const PAGES = {
  'index.html': { entry: 'src/main.jsx', tree: () => <App /> },
  'setup/index.html': { entry: 'src/setup-main.jsx', tree: () => <SetupApp /> },
  '404.html': { entry: 'src/not-found-main.jsx', tree: () => <NotFoundApp /> },
};
