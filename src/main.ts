import './styles.css';
import { Game } from './game';

const canvas = document.getElementById('game') as HTMLCanvasElement;
const ui = document.getElementById('ui') as HTMLElement;
const app = document.getElementById('app') as HTMLElement;

const game = new Game(canvas, ui, app);
game.start();

// Debug / automation hook (used by QA scripts).
(window as unknown as { __bb: Game }).__bb = game;
