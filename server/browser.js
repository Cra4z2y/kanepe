// Edge'i (yoksa Chrome'u) tam ekran açar ve DevTools protokolüyle yönetir.
// Bağlantı ağ portu yerine işlem borusundan yürür; başka program ya da site araya giremez.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { EventEmitter } from 'node:events';
import path from 'node:path';

const CANDIDATES = [
  process.env.KANEPE_BROWSER,
  ...[process.env['ProgramFiles(x86)'], process.env.ProgramFiles].filter(Boolean)
    .map((d) => path.join(d, 'Microsoft/Edge/Application/msedge.exe')),
  ...[process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA].filter(Boolean)
    .map((d) => path.join(d, 'Google/Chrome/Application/chrome.exe')),
];

const KEYS = {
  up: ['ArrowUp', 38], down: ['ArrowDown', 40], left: ['ArrowLeft', 37], right: ['ArrowRight', 39],
  ok: ['Enter', 13, '\r'], back: ['Escape', 27], backspace: ['Backspace', 8], tab: ['Tab', 9],
  full: ['f', 70, 'f', 'KeyF'],
};

export class Browser extends EventEmitter {
  #id = 0; #pending = new Map(); #buf = []; #pages = []; #proc; #ready = false;

  async launch(url, { profile, headless = false }) {
    const exe = CANDIDATES.find((p) => p && existsSync(p));
    if (!exe) throw new Error('Edge ya da Chrome bulunamadı. KANEPE_BROWSER ile yolunu verebilirsin.');
    const args = [
      `--app=${url}`, `--user-data-dir=${profile}`, '--remote-debugging-pipe', '--start-fullscreen',
      '--no-first-run', '--no-default-browser-check', '--hide-crash-restore-bubble',
      '--autoplay-policy=no-user-gesture-required', '--disable-features=Translate,msEdgeTranslate,msImplicitSignin',
      // Yönetici olarak açılan Edge kendini yeniden başlatıp boruyu koparıyor; normal kullanıcıda etkisizdir.
      '--do-not-de-elevate',
    ];
    if (headless) args.push('--headless=new', '--window-size=1920,1080', '--mute-audio');
    this.#proc = spawn(exe, args, { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
    this.#proc.on('error', (e) => this.emit('exit', e));
    this.#proc.on('exit', () => {
      for (const p of this.#pending.values()) p.reject(new Error('Tarayıcı kapandı'));
      this.#pending.clear();
      this.emit('exit', this.#pages.length || this.#ready ? undefined : new Error('Tarayıcı açılamadı ya da hemen kapandı.'));
    });
    this.#proc.stdio[3].on('error', () => {});
    this.#proc.stdio[4].on('data', (d) => this.#read(d));

    const first = new Promise((r) => this.once('page', r));
    await this.#send('Target.setDiscoverTargets', { discover: true });
    await first;
    this.#ready = true;
  }

  #read(d) {
    let i;
    while ((i = d.indexOf(0)) >= 0) {
      this.#buf.push(d.subarray(0, i));
      const msg = JSON.parse(Buffer.concat(this.#buf).toString());
      this.#buf = [];
      d = d.subarray(i + 1);
      if (msg.id) {
        const p = this.#pending.get(msg.id);
        this.#pending.delete(msg.id);
        if (msg.error) p?.reject(new Error(msg.error.message)); else p?.resolve(msg.result);
      } else this.#event(msg).catch(() => {});
    }
    if (d.length) this.#buf.push(d);
  }

  #send(method, params = {}, sessionId) {
    const id = ++this.#id;
    return new Promise((resolve, reject) => {
      this.#pending.set(id, { resolve, reject });
      this.#proc.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + '\0');
    });
  }

  async #event({ method, params, sessionId }) {
    if (method === 'Target.targetCreated') {
      const t = params.targetInfo;
      if (t.type !== 'page' || /^(devtools|edge|chrome):/.test(t.url) || this.#pages.some((p) => p.targetId === t.targetId)) return;
      const page = { targetId: t.targetId, url: t.url };
      this.#pages.push(page);
      page.sessionId = (await this.#send('Target.attachToTarget', { targetId: t.targetId, flatten: true })).sessionId;
      await this.#send('Page.enable', {}, page.sessionId);
      this.emit('page');
    } else if (method === 'Target.targetDestroyed') {
      this.#pages = this.#pages.filter((p) => p.targetId !== params.targetId);
    } else if (method === 'Page.frameNavigated' && !params.frame.parentId) {
      const page = this.#pages.find((p) => p.sessionId === sessionId);
      if (!page) return;
      page.url = params.frame.url;
      if (page === this.#pages[0]) this.emit('navigated', page.url);
    }
  }

  // Giriş pencereleri gibi açılan ek sayfalar varsa komutlar en üsttekine gider.
  get #top() { return this.#pages.findLast((p) => p.sessionId); }
  #page(method, params) {
    const p = this.#top;
    if (!p) return Promise.reject(new Error('Açık sayfa yok'));
    return this.#send(method, params, p.sessionId);
  }

  async goto(url, ua = '') {
    for (const p of this.#pages.slice(1)) await this.#send('Target.closeTarget', { targetId: p.targetId }).catch(() => {});
    this.#pages.length = 1;
    const s = this.#pages[0].sessionId;
    await this.#send('Emulation.setUserAgentOverride', { userAgent: ua }, s);
    const r = await this.#send('Page.navigate', { url }, s);
    if (r.errorText && r.errorText !== 'net::ERR_ABORTED') throw new Error(r.errorText);
  }

  async key(name) {
    const [key, code, text, physical] = KEYS[name];
    const base = { key, code: physical || key, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code };
    await this.#page('Input.dispatchKeyEvent', { ...base, type: text ? 'keyDown' : 'rawKeyDown', text });
    await this.#page('Input.dispatchKeyEvent', { ...base, type: 'keyUp' });
  }

  text(value) { return this.#page('Input.insertText', { text: value }); }

  async eval(expression) {
    const r = await this.#page('Runtime.evaluate', { expression, returnByValue: true, userGesture: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  }

  // Bir adım geri. Açılır pencereyse kapatır; geçmiş bittiyse false döner.
  async back() {
    if (this.#pages.length > 1) {
      await this.#send('Target.closeTarget', { targetId: this.#top.targetId });
      return true;
    }
    const { currentIndex, entries } = await this.#page('Page.getNavigationHistory');
    if (currentIndex < 1) return false;
    await this.#page('Page.navigateToHistoryEntry', { entryId: entries[currentIndex - 1].id });
    return true;
  }

  async screenshot() {
    return Buffer.from((await this.#page('Page.captureScreenshot', { format: 'png' })).data, 'base64');
  }

  close() { return this.#send('Browser.close').catch(() => {}); }
}
