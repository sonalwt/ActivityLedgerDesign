import { API_BASE_URL, getToken } from './api';

type Listener = (event: string, data: any) => void;

class RealtimeBus {
  private ws: WebSocket | null = null;
  private listeners: Map<string, Set<Listener>> = new Map();
  private subscribedTopics: Set<string> = new Set();
  private reconnectDelay = 1000;
  private explicitClose = false;

  ensure() {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    const token = getToken();
    if (!token) return;
    const wsUrl = API_BASE_URL.replace(/^http/, 'ws') + `/ws?token=${encodeURIComponent(token)}`;
    this.explicitClose = false;
    try {
      this.ws = new WebSocket(wsUrl);
    } catch {
      return;
    }
    this.ws.onopen = () => {
      this.reconnectDelay = 1000;
      // Resubscribe to topics
      this.subscribedTopics.forEach((topic) => {
        this.ws?.send(JSON.stringify({ action: 'subscribe', topic }));
      });
    };
    this.ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        const set = this.listeners.get(msg.topic);
        if (set) set.forEach((l) => l(msg.event, msg.data));
      } catch {
        /* ignore */
      }
    };
    this.ws.onclose = () => {
      this.ws = null;
      if (this.explicitClose) return;
      const delay = Math.min(this.reconnectDelay, 30000);
      this.reconnectDelay = Math.min(delay * 2, 30000);
      setTimeout(() => this.ensure(), delay);
    };
    this.ws.onerror = () => {
      try {
        this.ws?.close();
      } catch {
        /* ignore */
      }
    };
  }

  subscribe(topic: string, listener: Listener): () => void {
    let set = this.listeners.get(topic);
    if (!set) {
      set = new Set();
      this.listeners.set(topic, set);
    }
    set.add(listener);

    if (!this.subscribedTopics.has(topic)) {
      this.subscribedTopics.add(topic);
      this.ensure();
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({ action: 'subscribe', topic }));
      }
    } else {
      this.ensure();
    }

    return () => {
      const s = this.listeners.get(topic);
      if (s) {
        s.delete(listener);
        if (s.size === 0) {
          this.listeners.delete(topic);
          this.subscribedTopics.delete(topic);
          if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.ws.send(JSON.stringify({ action: 'unsubscribe', topic }));
          }
        }
      }
    };
  }

  close() {
    this.explicitClose = true;
    try {
      this.ws?.close();
    } catch {
      /* ignore */
    }
    this.ws = null;
  }
}

export const realtime = new RealtimeBus();
