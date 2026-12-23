// Street art: the murals on blank walls and the paintings on the crossings, drawn with a fat brush.
import { makeRng } from '../core/util.js';

const INK = '#1b1030';
export const MURALS = 8;
/** uv rect of mural k in its 4 x 2 sheet. */
export const muralUV = (k) => {
  const x = (k % 4) / 4, y = 0.5 - ((k / 4) | 0) / 2;
  return [x + 0.002, y + 0.004, x + 0.248, y + 0.496];
};
/** The colour each mural bleeds into, for the rest of its wall. */
export const MURAL_BG = ['#ff7a3d', '#19c3b2', '#5b2bd6', '#ffc72e', '#ff8fc4', '#1b1a5e', '#ff5470', '#0f8fc4'];
export const floorUV = (k) => [(k & 1) / 2, k < 2 ? 0.5 : 0, (k & 1) / 2 + 0.5, k < 2 ? 1 : 0.5];

/** Small drawing kit: every shape gets a colour and an ink line. */
function pen(g) {
  const P = {
    lw: 16,
    ink(fill, line = INK) {
      if (fill) {
        g.fillStyle = fill;
        g.fill();
      }
      if (line && P.lw) {
        g.strokeStyle = line;
        g.lineWidth = P.lw;
        g.lineJoin = g.lineCap = 'round';
        g.stroke();
      }
      return P;
    },
    dot(x, y, r, fill, line) {
      g.beginPath();
      g.arc(x, y, r, 0, 7);
      return P.ink(fill, line);
    },
    oval(x, y, rx, ry, a, fill, line) {
      g.beginPath();
      g.ellipse(x, y, rx, ry, a, 0, 7);
      return P.ink(fill, line);
    },
    poly(pts, fill, line) {
      g.beginPath();
      pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.closePath();
      return P.ink(fill, line);
    },
    /** An SVG path string. */
    path(d, fill, line) {
      const p = new Path2D(d);
      if (fill) {
        g.fillStyle = fill;
        g.fill(p);
      }
      if (line !== null) {
        g.strokeStyle = line || INK;
        g.lineWidth = P.lw;
        g.lineJoin = g.lineCap = 'round';
        g.stroke(p);
      }
      return P;
    },
    rays(x, y, n, r, a, b, off = 0) {
      for (let i = 0; i < n * 2; i++) {
        g.fillStyle = i % 2 ? a : b;
        g.beginPath();
        g.moveTo(x, y);
        g.arc(x, y, r, off + (i * Math.PI) / n, off + ((i + 1.02) * Math.PI) / n);
        g.fill();
      }
      return P;
    },
    star(x, y, r, fill, n = 5, q = 0.45, a0 = -1.57, line) {
      const p = [];
      for (let i = 0; i < n * 2; i++) p.push([x + Math.cos(a0 + (i * Math.PI) / n) * (i % 2 ? r * q : r), y + Math.sin(a0 + (i * Math.PI) / n) * (i % 2 ? r * q : r)]);
      return P.poly(p, fill, line);
    },
    flower(x, y, r, petal, eye, n = 6, a0 = 0) {
      for (let i = 0; i < n; i++) {
        const a = a0 + (i * Math.PI * 2) / n;
        P.oval(x + Math.cos(a) * r * 0.62, y + Math.sin(a) * r * 0.62, r * 0.46, r * 0.33, a, petal);
      }
      return P.dot(x, y, r * 0.34, eye);
    },
    /** Halftone patch fading along y. */
    tone(x, y, w, h, color, step = 26, up = false) {
      g.fillStyle = color;
      for (let j = 0; j * step < h; j++)
        for (let i = 0; i * step < w; i++) {
          const k = (up ? j * step : h - j * step) / h;
          g.beginPath();
          g.arc(x + i * step + (j % 2 ? step / 2 : 0), y + j * step, k * step * 0.52, 0, 7);
          g.fill();
        }
      return P;
    },
  };
  return P;
}

const PAINT = [
  // the big wave under a striped sun
  (g, P) => {
    P.rays(512, 430, 14, 900, '#ff7a3d', '#ffb13d');
    P.dot(512, 430, 250, '#ffe45c');
    g.fillStyle = '#ff5470';
    for (let i = 0; i < 6; i++) g.fillRect(262, 470 + i * 34, 500, 8 + i * 4);
    P.path('M-40 760C120 700 180 420 430 330C640 260 830 350 850 520C770 440 660 450 620 540C590 620 660 700 780 700C880 700 960 660 1070 640L1070 1070L-40 1070Z', '#1577d1');
    P.path('M-40 860C160 800 240 560 420 470C340 640 420 860 660 880C820 894 940 830 1070 800L1070 1070L-40 1070Z', '#19b9e0');
    P.path('M-40 960C140 900 260 900 380 950C520 1010 720 1010 1070 930L1070 1070L-40 1070Z', '#7ff0e8');
    for (const [x, y, r] of [[430, 330, 46], [510, 300, 52], [600, 290, 54], [690, 310, 50], [768, 356, 46], [826, 420, 42], [850, 500, 34], [800, 470, 26]]) P.dot(x, y, r, '#fff');
    P.path('M130 330q35 -40 70 0q35 -40 70 0M700 160q30 -34 60 0q30 -34 60 0');
  },
  // cool cat
  (g, P) => {
    P.rays(512, 1024, 12, 1300, '#19c3b2', '#5fe0c8');
    P.path('M150 1060C150 820 260 760 512 760C764 760 874 820 874 1060Z', '#ff2fa8');
    P.path('M430 770L512 900L594 770Z', '#fff');
    P.path('M210 330L200 90L390 190C470 165 554 165 634 190L824 90L814 330C860 430 850 560 770 660C690 750 334 750 254 660C174 560 164 430 210 330Z', '#ff9a1f');
    P.path('M245 250L240 160L330 210Z', '#ffc4d8').path('M779 250L784 160L694 210Z', '#ffc4d8');
    for (const d of ['M470 190L480 290', 'M512 184L512 300', 'M554 190L544 290', 'M196 470L280 480', 'M828 470L744 480', 'M210 550L290 540', 'M814 550L734 540']) P.path(d);
    P.path('M250 360L774 360L760 420C745 540 580 540 556 420L468 420C444 540 279 540 264 420Z', '#1b1030');
    P.lw = 12;
    P.path('M300 390L370 390L320 470Z', '#19e3ff', null).path('M600 390L670 390L620 470Z', '#19e3ff', null);
    P.lw = 16;
    P.oval(512, 580, 150, 90, 0, '#fff3dc');
    P.path('M480 545L544 545L512 580Z', '#ff5470').path('M512 580C512 640 440 640 430 600M512 580C512 640 584 640 594 600');
    for (const s of [-1, 1]) for (const y of [-20, 20]) P.path(`M${512 + s * 170} ${590 + y}L${512 + s * 360} ${580 + y * 2.4}`);
    P.star(150, 900, 70, '#ffe45c').star(880, 800, 50, '#ffe45c');
  },
  // octopus on the night shift
  (g, P) => {
    P.rays(512, 460, 10, 900, '#5b2bd6', '#4718b8');
    P.tone(0, 660, 1030, 380, '#ff2fa8', 30, true);
    const arm = (d, c) => {
      P.lw = 100;
      P.path(d, null, INK);
      P.lw = 70;
      P.path(d, null, c);
      g.setLineDash([2, 52]);
      P.lw = 24;
      P.path(d, null, '#ffc9e4');
      g.setLineDash([]);
      P.lw = 16;
    };
    for (const d of ['M420 640C300 760 120 720 110 560C104 470 200 450 220 530', 'M604 640C724 760 904 720 914 560C920 470 824 450 804 530', 'M440 680C380 860 200 820 170 930', 'M584 680C644 860 824 820 854 930', 'M480 700C470 860 400 880 400 1000', 'M544 700C554 860 624 880 624 1000']) arm(d, '#ff4fa0');
    P.path('M280 470C250 200 380 110 512 110C644 110 774 200 744 470C740 640 660 740 512 740C364 740 284 640 280 470Z', '#ff4fa0');
    P.path('M300 260C350 120 674 120 724 260L760 300L264 300Z', '#ffc400').path('M264 300L760 300L740 340L284 340Z', '#1b1030');
    g.fillStyle = '#1b1030';
    for (let i = 0; i < 10; i++) g.fillRect(330 + i * 38, 238 + (i % 2) * 22, 38, 22);
    P.dot(420, 470, 78, '#fff').dot(604, 470, 78, '#fff').dot(440, 480, 36, INK).dot(624, 480, 36, INK).dot(452, 464, 11, '#fff', null).dot(636, 464, 11, '#fff', null);
    P.path('M430 610C480 670 544 670 594 610', '#7a0f50');
    // juggled cabs
    for (const [x, y, a, c] of [[150, 380, -0.3, '#ffc400'], [880, 380, 0.3, '#19e3ff']]) {
      g.save();
      g.translate(x, y);
      g.rotate(a);
      P.path('M-110 40L-106 -4L-60 -10L-34 -56L44 -56L70 -10L108 0L110 40Z', c).path('M-24 -44L4 -44L4 -12L-44 -12Z', '#fff').dot(-58, 42, 26, '#fff').dot(60, 42, 26, '#fff');
      g.restore();
    }
  },
  // toucan in the leaves
  (g, P) => {
    P.rays(560, 420, 12, 900, '#ffc72e', '#ffd95e');
    const leaf = (x, y, a, s, c) => {
      g.save();
      g.translate(x, y);
      g.rotate(a);
      g.scale(s, s);
      P.path('M0 0C-130 -120 -130 -330 0 -470C130 -330 130 -120 0 0Z', c).path('M0 -20L0 -400M0 -110L-60 -170M0 -110L60 -170M0 -210L-66 -270M0 -210L66 -270');
      g.restore();
    };
    for (const q of [[80, 420, 2.4, 0.8, '#1fae5b'], [960, 300, -2.5, 0.8, '#0f8f7f'], [900, 1060, -0.7, 1.1, '#39d36b'], [130, 1080, 0.5, 1.1, '#0f8f7f'], [300, 1100, 0.1, 0.8, '#39d36b'], [1010, 760, -1.2, 0.9, '#1fae5b']]) leaf(...q);
    P.path('M420 1010C330 820 330 560 420 430C500 320 660 330 700 450C740 600 720 860 600 1010Z', '#1b1030');
    P.path('M470 620C430 520 480 420 580 420C680 420 700 520 670 610C620 680 520 690 470 620Z', '#fff');
    P.path('M640 440C760 330 960 380 990 560C900 520 800 560 690 560Z', '#ff6a2a').path('M690 560C800 560 900 520 990 560C930 640 800 660 680 610Z', '#ff2f5f');
    P.path('M900 400C960 430 985 490 990 560C950 540 900 530 880 540Z', '#1b1030');
    P.dot(590, 490, 46, '#19e3ff').dot(590, 490, 20, INK).dot(598, 482, 7, '#fff', null);
    P.path('M400 720C300 800 300 960 380 1040C470 960 480 820 400 720Z', '#19b5fe');
    P.flower(190, 230, 110, '#ff2fa8', '#ffe45c').flower(840, 860, 90, '#ffffff', '#ff6a2a');
  },
  // loose shapes
  (g, P) => {
    g.fillStyle = '#ff8fc4';
    g.fillRect(0, 0, 1024, 1024);
    P.tone(560, 0, 470, 420, '#ff5fa8', 30);
    P.dot(250, 270, 190, '#ffc72e').dot(250, 270, 110, '#ff8fc4').dot(250, 270, 50, '#5b2bd6');
    P.poly([[520, 90], [930, 180], [640, 440]], '#19c3b2');
    g.save();
    g.beginPath();
    g.rect(90, 560, 330, 330);
    g.clip();
    for (let i = -4; i < 12; i++) P.poly([[90 + i * 60, 560], [120 + i * 60, 560], [-210 + i * 60 + 30, 890], [-240 + i * 60 + 30, 890]], '#1b1030', null);
    g.restore();
    g.strokeRect(90, 560, 330, 330);
    P.lw = 44;
    P.path('M500 600q60 -80 120 0t120 0t120 0t120 0', null, INK);
    P.lw = 20;
    P.path('M500 600q60 -80 120 0t120 0t120 0t120 0', null, '#ffe45c');
    P.lw = 16;
    P.path('M560 960A190 190 0 0 1 940 960Z', '#ff5a2a').path('M640 960A110 110 0 0 1 860 960Z', '#fff');
    for (const [x, y, a] of [[480, 480, 0.4], [820, 500, -0.6], [470, 940, 1.2], [70, 500, 0.2], [600, 720, 0.8], [930, 700, 0]]) {
      g.save();
      g.translate(x, y);
      g.rotate(a);
      P.poly([[-48, -14], [48, -14], [48, 14], [-48, 14]], '#fff');
      g.restore();
    }
    P.star(450, 90, 60, '#5b2bd6', 4, 0.4);
  },
  // astronaut with a flower
  (g, P) => {
    g.fillStyle = '#1b1a5e';
    g.fillRect(0, 0, 1024, 1024);
    P.lw = 0;
    const rng = makeRng(3);
    for (let i = 0; i < 60; i++) P.star(rng() * 1024, rng() * 1024, 6 + rng() * 18, i % 3 ? '#fff' : '#ffe45c', 4, 0.25);
    P.lw = 16;
    P.dot(830, 210, 150, '#ff6a8f');
    P.path('M640 270C760 330 960 260 1030 120', null, INK);
    P.lw = 26;
    P.path('M622 262C740 340 980 270 1050 110', null, '#ffe45c');
    P.lw = 16;
    P.path('M-20 1060C160 860 860 860 1050 1060Z', '#8f6bff').oval(240, 990, 60, 20, 0, '#6a45e0').oval(700, 960, 80, 22, 0, '#6a45e0');
    P.path('M300 940C270 760 300 640 400 610L630 610C730 640 750 760 720 940Z', '#f4f1ff');
    P.path('M330 660C220 700 180 800 230 880L300 850C290 800 310 760 350 740Z', '#f4f1ff').path('M700 660C800 640 850 560 850 470L772 460C770 530 730 570 670 590Z', '#f4f1ff');
    P.path('M440 700L590 700L590 800L440 800Z', '#19e3ff').dot(480, 750, 18, '#ff5470').dot(550, 750, 18, '#ffe45c');
    P.dot(512, 420, 226, '#f4f1ff').oval(512, 430, 168, 142, 0, '#2b1a7a');
    P.path('M392 380C420 320 480 306 530 312', null, '#19e3ff');
    P.dot(590, 480, 16, '#ff8fc4', null).dot(440, 500, 12, '#ffe45c', null);
    P.path('M812 470L820 330', null, INK).flower(822, 280, 92, '#ff5dae', '#ffe45c', 7);
  },
  // peace and flowers
  (g, P) => {
    P.rays(512, 560, 16, 900, '#ff5470', '#ff7d8f');
    P.dot(512, 560, 350, '#ffe45c');
    for (const [x, y, r, a, b, n] of [[200, 800, 150, '#19b5fe', '#fff', 6], [830, 790, 160, '#ff2fa8', '#ffe45c', 7], [330, 940, 130, '#ffffff', '#ff6a2a', 8], [700, 950, 130, '#8f5bff', '#ffe45c', 6]]) P.flower(x, y, r, a, b, n);
    P.path('M390 1060L380 720C330 650 330 590 390 570L330 210C322 150 400 130 420 190L490 480L560 170C576 110 652 126 644 190L610 520C690 520 720 590 690 660L650 740L640 1060Z', '#c98a5e');
    P.path('M392 572C450 540 520 560 520 620C520 690 440 700 400 680M520 600C560 560 620 560 640 610C650 660 600 690 550 680M470 700C520 720 560 760 550 820');
    P.path('M380 930L645 930L645 985L385 985Z', '#19e3ff');
    P.flower(170, 170, 90, '#ffe45c', '#5b2bd6').flower(870, 220, 110, '#fff', '#19c3b2', 8);
    P.star(740, 420, 40, '#fff', 4, 0.3).star(260, 470, 46, '#fff', 4, 0.3);
  },
  // two koi
  (g, P) => {
    g.fillStyle = '#0f8fc4';
    g.fillRect(0, 0, 1024, 1024);
    P.lw = 14;
    for (const [x, y] of [[180, 180], [860, 860], [900, 160], [130, 880], [512, 512]]) for (let r = 40; r < 330; r += 62) P.dot(x, y, r, null, r % 124 === 40 ? '#5fe0f0' : '#3fb8e0');
    const koi = (x, y, a, s, body, spot) => {
      g.save();
      g.translate(x, y);
      g.rotate(a);
      g.scale(s, s);
      P.lw = 18;
      P.path('M-250 20C-330 -90 -430 -110 -470 -60C-420 -30 -420 40 -480 90C-410 120 -320 90 -250 20Z', spot);
      P.path('M60 -110C40 -220 -60 -240 -110 -200C-70 -170 -60 -130 -60 -90Z', spot).path('M60 110C40 220 -60 240 -110 200C-70 170 -60 130 -60 90Z', spot);
      P.path('M300 0C240 -130 -40 -170 -270 0C-40 170 240 130 300 0Z', body);
      P.path('M120 -104C60 -40 -40 -40 -80 -112C-20 -128 60 -124 120 -104Z', spot).path('M-60 96C-20 40 60 40 100 106C40 122 -20 116 -60 96Z', spot).path('M190 -76C170 -20 170 20 190 76', null);
      P.dot(236, -34, 16, INK).dot(236, 34, 16, INK);
      P.path('M290 -20C340 -50 350 -80 340 -100M290 20C340 50 350 80 340 100', null);
      g.restore();
    };
    koi(480, 330, 0.35, 1.12, '#fff', '#ff5a2a');
    koi(560, 730, 3.5, 1.12, '#ffd21f', '#fff');
    for (const [x, y, r] of [[860, 420, 80], [170, 560, 90], [800, 560, 50]]) {
      P.path(`M${x} ${y}L${x + r} ${y - r * 0.4}A${r * 1.08} ${r * 1.08} 0 1 1 ${x + r * 0.4} ${y - r}Z`, '#39d36b');
    }
    P.flower(250, 600, 60, '#ff8fc4', '#ffe45c', 7);
  },
];
export function paintMurals(g, S) {
  PAINT.forEach((fn, k) => {
    g.save();
    g.beginPath();
    g.rect((k % 4) * S, ((k / 4) | 0) * S, S, S);
    g.clip();
    g.translate((k % 4) * S, ((k / 4) | 0) * S);
    g.scale(S / 1024, S / 1024);
    g.fillStyle = MURAL_BG[k];
    g.fillRect(0, 0, 1024, 1024);
    fn(g, pen(g));
    // brush frame, so the painting sits in its wall
    g.strokeStyle = MURAL_BG[k];
    g.lineWidth = 34;
    g.strokeRect(0, 0, 1024, 1024);
    g.restore();
  });
}

/** Four road paintings, 16 m square each: sun, compass, spiral fish pond and daisy. Worn at the edges. */
export function paintFloors(g, S, base) {
  const art = [
    (P) => {
      P.star(512, 512, 470, '#ff6a2a', 16, 0.72).star(512, 512, 400, '#ffc72e', 16, 0.7, -1.47).dot(512, 512, 250, '#ffe45c');
      P.dot(430, 470, 26, INK).dot(594, 470, 26, INK).path('M400 570C450 650 574 650 624 570', '#ff2f5f').oval(370, 560, 34, 24, 0, '#ff8f5f', null).oval(654, 560, 34, 24, 0, '#ff8f5f', null);
    },
    (P) => {
      P.dot(512, 512, 460, '#19c3b2').dot(512, 512, 390, '#fff3dc').star(512, 512, 380, '#ff2fa8', 4, 0.26, -0.785).star(512, 512, 450, '#5b2bd6', 4, 0.24).dot(512, 512, 90, '#ffc400').star(512, 512, 60, INK, 5, 0.45, -1.57, null);
    },
    (P) => {
      P.dot(512, 512, 460, '#0f8fc4');
      ['#19b9e0', '#5fe0f0', '#fff3dc', '#ff8fc4', '#ff2f5f'].forEach((c, i) => P.dot(512 + 30 * Math.cos(i * 1.9), 512 + 30 * Math.sin(i * 1.9), 370 - i * 72, c));
      for (let i = 0; i < 8; i++) P.star(512 + Math.cos(i * 0.785) * 415, 512 + Math.sin(i * 0.785) * 415, 34, '#ffe45c', 4, 0.35);
    },
    (P) => {
      P.dot(512, 512, 465, '#8f5bff').flower(512, 512, 440, '#fff', '#ffc72e', 10).dot(512, 512, 180, '#ffc72e');
      P.dot(450, 480, 20, INK).dot(574, 480, 20, INK).path('M440 560C480 610 544 610 584 560');
    },
  ];
  art.forEach((fn, k) => {
    g.save();
    g.beginPath();
    g.rect((k & 1) * S, (k >> 1) * S, S, S);
    g.clip();
    g.translate((k & 1) * S, (k >> 1) * S);
    g.scale(S / 1024, S / 1024);
    g.drawImage(base, 0, 0, 1024, 1024);
    const P = pen(g);
    P.lw = 14;
    g.globalAlpha = 0.93;
    fn(P);
    // tyres have been here
    g.globalAlpha = 0.1;
    const rng = makeRng(40 + k);
    for (let i = 0; i < 700; i++) {
      g.fillStyle = '#5a5d68';
      g.fillRect(rng() * 1024, rng() * 1024, 4 + rng() * 14, 4 + rng() * 14);
    }
    g.restore();
  });
}
