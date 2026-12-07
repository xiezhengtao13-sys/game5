import './styles.css';
import { CrownfallApp } from './ui/app';

const appEl = document.getElementById('app');
if (appEl) {
  new CrownfallApp(appEl);
}
