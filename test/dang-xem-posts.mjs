// Made-up posts on the repo's X fixture (test/x-fixture.html, not edited: this changes a copy in memory).
import fs from 'node:fs';
import path from 'node:path';
export const root = path.resolve(import.meta.dirname, '..');
const GH = (s) => ` <a href="https://t.co/x">github.com/${s}</a>`;
export const BAI = [
  ['Lan Phạm', 'lanpham_mau', 'Trời Đà Lạt sáng nay đẹp quá, cả nhà đi dạo một vòng hồ.'],
  ['Kiln Engine', 'kiln_mau', 'Introducing Kiln 2.0, an open source engine that runs Qwen4 35B at 149 tok/s on one DGX Spark. Same output as plain decode.' + GH('kiln-mau/kiln')],
  ['Minh Đỗ', 'minhdo_mau', 'Ai biết quán phở nào ngon gần ga không, chỉ mình với.'],
  ['Studio Sen', 'studiosen_mau', 'We just released an open-weight voice model: TTS in 25 languages, real-time on a laptop CPU.' + GH('sen-mau/voice'), { photo: 1 }],
  ['Tin Nhanh', 'tinnhanh_mau', 'New: Kiln 2.0 is out, the open source engine for DGX Spark at 149 tok/s.' + GH('kiln-mau/kiln')],
  ['Cửa hàng GPU', 'gpushop_mau', 'RTX 5090 now available, open source ready, 4x faster inference', { ad: 1 }],
  ['Hà Vũ', 'havu_mau', 'Giveaway! Introducing our crypto airdrop, now available on iPhone.'],
  ['Agent Lab', 'agentlab_mau', 'Our coding agent harness is now open source: subagents plan, one worker writes, one reviews.' + GH('agentlab-mau/harness')],
  ['Quang Lê', 'quangle_mau', 'Trận tối qua hay thật, hiệp hai đội nhà chơi khác hẳn.'],
  ['Pixel Thợ', 'pixeltho_mau', 'Meet Tile4K: a ComfyUI node that upscales video to 4K in 6 GB of VRAM. Weights on Hugging Face.'],
];
export function html(posts = BAI) {
  let s = fs.readFileSync(path.join(root, 'test/x-fixture.html'), 'utf8');
  const swap = (a, b) => { if (!s.includes(a)) throw new Error('fixture changed: ' + a); s = s.replace(a, () => b); };
  swap("(function () {\n  var OVER", 'var BAI = ' + JSON.stringify(posts).replace(/</g, '\\u003c') + ";\n(function () {\n  var OVER");
  swap("var no = +it.id - 1000;", "var no = +it.id - 1000, b = BAI[no] || ['User ' + it.id, 'u', t.join(' ')], qc = b[3];");
  swap(`<a href="/u">User ' + it.id + '</a> <a href="/u/status/'`, `<a href="/' + b[1] + '">' + b[0] + '</a> <a href="/' + b[1] + '/status/'`);
  swap(`'<div data-testid="tweetText">' + t.join(' ') + '</div>' + (it.ad ?`, `'<div data-testid="tweetText">' + b[2] + '</div>' + (qc && qc.ad ? '<div><span>Ad</span></div>' : '') + (qc && qc.quote ? '<div role="link"><div data-testid="User-Name"><a href="/q">Quoted</a></div><div data-testid="tweetText">' + qc.quote + '</div></div>' : '') + (qc && qc.card ? '<div data-testid="card.wrapper"><div><span>' + qc.card + '</span></div></div>' : '') + (qc && qc.photo ? '<div style="height:200px">' + PHOTO + '</div>' : '') + (it.ad ?`);
  // The sample posts come first, without the fixture's own ads, separators and conversations among them.
  swap("sep: i % 11 === 5, ad: i % 13 === 7,", "sep: i >= BAI.length && i % 11 === 5, ad: i >= BAI.length && i % 13 === 7,");
  swap("return i % 9 === 3 &&", "return i > BAI.length && i % 9 === 3 &&");
  return s;
}
