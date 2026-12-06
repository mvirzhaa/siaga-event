import { registerRootComponent } from 'expo';
import './src/lib/tracking'; // daftarkan background task live tracking sebelum app dimuat
import App from './App';

registerRootComponent(App);
