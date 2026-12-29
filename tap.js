// Same 1080-wide coordinates and seven glints as touch() in trailer/render.cjs.
// Small independent canvases let a tap finish even when its button disappears.
const layer = document.createElement('div');
layer.className = 'tap-effects';
layer.setAttribute('aria-hidden', 'true');
document.body.append(layer);

const easeOut = t => 1 - (1 - Math.min(1, t)) ** 3;
const star = new Path2D('M0 -1Q.09 -.11 .8 0Q.09 .11 0 1Q-.09 .11 -.8 0Q-.09 -.11 0 -1Z');

function draw(ctx, t) {
  ctx.clearRect(-180, -180, 360, 360);
  const fade = Math.min(1, Math.max(0, (t - .03) / .32));
  ctx.globalAlpha = 1 - fade * fade * (3 - 2 * fade);
  ctx.beginPath();
  ctx.arc(0, 0, 24 + 98 * easeOut(t / .41), 0, 2 * Math.PI);
  ctx.fillStyle = '#ffe99e38';
  ctx.fill();
  ctx.lineWidth = 10;
  ctx.strokeStyle = '#996022b8';
  ctx.stroke();
  ctx.lineWidth = 5;
  ctx.strokeStyle = '#fff8d8';
  ctx.stroke();

  for (let i = 0; i < 7; i++) {
    const size = i % 3;
    const f = t / (.36 + .025 * size);
    if (f >= 1) continue;
    const glow = Math.sin(Math.PI * f);
    const radius = (16 + size * 3) * glow;
    const distance = 43 + easeOut(t / .39) * (78 + 17 * size);
    const angle = i * 2 * Math.PI / 7 + .3;
    ctx.save();
    ctx.translate(distance * Math.cos(angle), distance * .77 * Math.sin(angle) - 15 * f);
    ctx.rotate(.4 * f);
    ctx.scale(radius, radius);
    ctx.globalAlpha = Math.min(1, glow * 2);
    ctx.fillStyle = '#e8af43';
    ctx.fill(star);
    ctx.scale(.52, .52);
    ctx.fillStyle = '#fff8d5';
    ctx.fill(star);
    ctx.restore();
  }
}

export function showTap(x, y, width) {
  const side = Math.min(180, width / 3);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = Math.ceil(side * Math.min(devicePixelRatio, 3));
  canvas.style.cssText = 'left:' + (x - side / 2) + 'px;top:' + (y - side / 2) +
    'px;width:' + side + 'px;height:' + side + 'px';
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.scale(canvas.width / 360, canvas.height / 360);
  ctx.translate(180, 180);
  layer.append(canvas);
  if (layer.childElementCount > 4) layer.firstElementChild.remove();

  const start = performance.now();
  function frame(now) {
    if (!canvas.isConnected) return;
    const t = Math.max(0, (now - start) / 1000);
    if (t >= .41) return canvas.remove();
    draw(ctx, t);
    requestAnimationFrame(frame);
  }
  // Wait for the click to open/close its dialog before choosing the top layer.
  requestAnimationFrame(now => {
    if (!canvas.isConnected) return;
    const modal = document.querySelector('dialog[open]');
    if (modal && canvas.showPopover) {
      canvas.popover = 'manual';
      canvas.showPopover();
    } else if (modal) {
      modal.append(canvas);
    }
    frame(now);
  });
}
