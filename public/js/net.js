// Подключение к игровому серверу по WebSocket с автоповтором.
(function () {
  class Net {
    constructor() {
      this.ws = null;
      this.handlers = {};
      this.wanted = false;
      this.ready = false;
      this.retry = 0;
      this.queue = [];
    }

    url() {
      const custom = (localStorage.getItem('cup.server') || '').trim();
      if (custom) return custom.replace(/^http/, 'ws').replace(/\/?$/, '') + '/ws';
      const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
      return `${proto}//${location.host}/ws`;
    }

    on(type, fn) { (this.handlers[type] = this.handlers[type] || []).push(fn); }
    emit(type, data) { (this.handlers[type] || []).forEach(fn => fn(data)); }

    connect() {
      this.wanted = true;
      if (this.ws && (this.ws.readyState === 0 || this.ws.readyState === 1)) return;
      let ws;
      try { ws = new WebSocket(this.url()); } catch (e) { this.emit('status', 'error'); return this.schedule(); }
      this.ws = ws;
      this.emit('status', 'connecting');
      ws.onopen = () => {
        this.retry = 0;
        this.ready = true;
        this.emit('status', 'open');
        this.emit('open');
        const q = this.queue; this.queue = [];
        q.forEach(m => this.send(m));
      };
      ws.onmessage = (ev) => {
        let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
        this.emit(m.t, m);
      };
      ws.onclose = () => {
        const was = this.ready;
        this.ready = false;
        if (this.ws === ws) this.ws = null;
        this.emit('status', 'closed');
        if (was) this.emit('close');
        if (this.wanted) this.schedule();
      };
      ws.onerror = () => {};
    }

    schedule() {
      clearTimeout(this.timer);
      const delay = Math.min(10000, 1000 * Math.pow(1.6, this.retry++));
      this.timer = setTimeout(() => { if (this.wanted) this.connect(); }, delay);
    }

    send(msg) {
      if (this.ready && this.ws) this.ws.send(JSON.stringify(msg));
      else if (msg.t !== 'in') { this.queue.push(msg); this.connect(); }
    }

    reconnectNow() {
      this.retry = 0;
      if (this.ws) { try { this.ws.close(); } catch (e) { /* ignore */ } }
      this.ws = null; this.ready = false;
      this.connect();
    }
  }
  window.Net = Net;
})();
