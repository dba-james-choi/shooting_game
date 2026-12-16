import './styles.css';
import { Game } from './game';

const canvas = document.getElementById('game') as HTMLCanvasElement;
const ui = document.getElementById('ui') as HTMLElement;
const app = document.getElementById('app') as HTMLElement;

function showFatal(): void {
  ui.innerHTML = `
    <div class="overlay fatal">
      <div class="logo"><span class="l1">BRIDGE</span><span class="l2">BLITZ</span></div>
      <p class="fatal-msg">이 브라우저에서 3D 그래픽(WebGL)을 사용할 수 없어 게임을 시작할 수 없어요.</p>
      <p class="fatal-hint">최신 Chrome · Safari · Edge · Firefox에서 열거나, 브라우저 설정의 <b>하드웨어 가속</b>을 켠 뒤 새로고침해 주세요.</p>
    </div>`;
}

try {
  const game = new Game(canvas, ui, app);
  game.start();
  // Debug / automation hook (used by QA scripts).
  (window as unknown as { __bb: Game }).__bb = game;
} catch (err) {
  console.error(err);
  showFatal();
}
