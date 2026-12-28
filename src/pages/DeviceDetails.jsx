import { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  ArrowLeft, Users, MessageCircle, RefreshCw, Search, Send,
  ListOrdered, QrCode, Copy, Check, Smartphone, Phone, Lock, AlertCircle,
} from 'lucide-react';
import { listDeviceGroups } from '../api';
import { useRolePath } from '../hooks/useRolePath';
import StatusBadge from '../components/StatusBadge';
import socket, { subscribeDevice } from '../socket';
import toast from 'react-hot-toast';

const AVATAR_COLORS = [
  'linear-gradient(135deg,#128c7e,#25d366)',
  'linear-gradient(135deg,#3b82f6,#1d4ed8)',
  'linear-gradient(135deg,#8b5cf6,#6d28d9)',
  'linear-gradient(135deg,#f59e0b,#d97706)',
  'linear-gradient(135deg,#ec4899,#be185d)',
  'linear-gradient(135deg,#06b6d4,#0e7490)',
];

function groupColor(id = '') {
  let hash = 0;
  for (const ch of id) hash = (hash * 31 + ch.charCodeAt(0)) & 0xffffffff;
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}

function formatTime(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  const diff = Date.now() - d.getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return d.toLocaleDateString();
}

export default function DeviceDetails() {
  const { token } = useParams();
  const navigate = useNavigate();
  const rolePath = useRolePath();

  const [device, setDevice] = useState(null);
  const [groups, setGroups] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [copied, setCopied] = useState(false);
  const seenMessageIdsRef = useRef(new Set());
  const wasConnectedRef = useRef(socket.connected);

  const load = useCallback(async (forceRefresh = false, silent = false) => {
    if (!token) return;
    if (!silent) {
      if (forceRefresh) setRefreshing(true);
      else setLoading(true);
    }
    try {
      const data = await listDeviceGroups(token, forceRefresh);
      setDevice(data.device || null);
      setGroups(data.groups || []);
    } catch (err) {
      if (!silent) toast.error(err.message);
    } finally {
      if (!silent) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [token]);

  useEffect(() => {
    seenMessageIdsRef.current.clear();
    load(false);
  }, [load]);

  useEffect(() => {
    if (!token) return;

    const unsubscribe = subscribeDevice(token);

    const onConnect = () => {
      if (!wasConnectedRef.current) {
        load(false, true);
      }
      wasConnectedRef.current = true;
    };

    const onDisconnect = () => {
      wasConnectedRef.current = false;
    };

    const onStatus = ({ token: t, status, isReady }) => {
      if (t !== token) return;
      setDevice((prev) => (prev ? { ...prev, status, isReady: Boolean(isReady) } : prev));
    };

    const onConnected = ({ token: t }) => {
      if (t !== token) return;
      setDevice((prev) => (prev ? { ...prev, status: 'connected', isReady: true } : prev));
      load(true, true);
    };

    const onGroupsSynced = ({ token: t }) => {
      if (t !== token) return;
      load(false, true);
    };

    const onGroupMessage = ({ token: t, message }) => {
      if (t !== token || !message) return;
      if (message.messageId) {
        if (seenMessageIdsRef.current.has(message.messageId)) return;
        seenMessageIdsRef.current.add(message.messageId);
      }
      let missingGroup = false;
      setGroups((prev) => {
        const idx = prev.findIndex((g) => g.id === message.groupJid);
        if (idx === -1) {
          missingGroup = true;
          return [
            {
              id: message.groupJid,
              subject: message.groupJid,
              description: '',
              participantCount: 0,
              announce: false,
              messageCount: 1,
              lastMessage: message.body,
              lastMessageAt: message.timestamp,
              lastSender: message.senderName,
              lastFromMe: message.fromMe,
            },
            ...prev,
          ];
        }
        const updated = {
          ...prev[idx],
          messageCount: (prev[idx].messageCount || 0) + 1,
          lastMessage: message.body,
          lastMessageAt: message.timestamp,
          lastSender: message.senderName,
          lastFromMe: message.fromMe,
        };
        const rest = prev.filter((_, i) => i !== idx);
        return [updated, ...rest];
      });
      if (missingGroup) {
        load(true, true);
      }
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('device:status', onStatus);
    socket.on('device:connected', onConnected);
    socket.on('groups:synced', onGroupsSynced);
    socket.on('group:message', onGroupMessage);

    return () => {
      unsubscribe();
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('device:status', onStatus);
      socket.off('device:connected', onConnected);
      socket.off('groups:synced', onGroupsSynced);
      socket.off('group:message', onGroupMessage);
    };
  }, [token, load]);

  const filteredGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return groups;
    return groups.filter(
      (g) =>
        (g.subject || '').toLowerCase().includes(q) ||
        (g.description || '').toLowerCase().includes(q) ||
        (g.id || '').toLowerCase().includes(q)
    );
  }, [groups, search]);

  const totalMessages = useMemo(
    () => groups.reduce((sum, g) => sum + (g.messageCount || 0), 0),
    [groups]
  );

  const copyToken = () => {
    navigator.clipboard.writeText(token);
    setCopied(true);
    toast.success('Device token copied!');
    setTimeout(() => setCopied(false), 2000);
  };

  if (loading) {
    return (
      <div className="empty-state">
        <div className="spinner spinner-lg" />
      </div>
    );
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-4" style={{ flexWrap: 'wrap', gap: 10 }}>
        <button className="btn btn-secondary btn-sm" onClick={() => navigate(rolePath('/'))}>
          <ArrowLeft size={14} /> Back to Dashboard
        </button>
        <div className="flex gap-2" style={{ flexWrap: 'wrap' }}>
          <button
            className="btn btn-secondary btn-sm"
            onClick={() => load(true)}
            disabled={refreshing}
          >
            <RefreshCw size={14} className={refreshing ? 'spin' : ''} />
            {refreshing ? 'Refreshing…' : 'Refresh Groups'}
          </button>
          {device?.status === 'qr_ready' && (
            <button
              className="btn btn-primary btn-sm"
              onClick={() => navigate(rolePath(`/add-device/${token}`), { state: { device } })}
            >
              <QrCode size={14} /> Scan QR
            </button>
          )}
          <button
            className="btn btn-primary btn-sm"
            disabled={!device?.isReady}
            onClick={() => navigate(rolePath('/send'), { state: { device } })}
          >
            <Send size={14} /> Send Message
          </button>
          <button
            className="btn btn-secondary btn-sm"
            onClick={() => navigate(rolePath('/queue'), { state: { device } })}
          >
            <ListOrdered size={14} /> Queue
          </button>
        </div>
      </div>

      {device && (
        <div className="card mb-6">
          <div className="card-body">
            <div className="flex items-center gap-4" style={{ flexWrap: 'wrap' }}>
              <div className="device-avatar" style={{ width: 52, height: 52, fontSize: 20 }}>
                {(device.label || 'D')[0].toUpperCase()}
              </div>
              <div style={{ flex: '1 1 240px', minWidth: 0 }}>
                <div className="flex items-center gap-2" style={{ flexWrap: 'wrap' }}>
                  <h2 style={{ fontSize: 18, fontWeight: 700 }}>{device.label || 'Unnamed Device'}</h2>
                  <StatusBadge status={device.status} />
                </div>
                <div className="flex gap-4 text-sm text-muted" style={{ marginTop: 6, flexWrap: 'wrap' }}>
                  {device.phoneNumber && (
                    <span className="flex items-center gap-2">
                      <Phone size={13} /> +{device.phoneNumber}
                      {device.pushName ? ` (${device.pushName})` : ''}
                    </span>
                  )}
                  <span className="flex items-center gap-2">
                    <Smartphone size={13} /> <span className="mono">{device.session}</span>
                  </span>
                  {device.createdAt && (
                    <span>Created: {new Date(device.createdAt).toLocaleDateString()}</span>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span className="mono text-muted" style={{ maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {device.token}
                </span>
                <button className="btn btn-secondary btn-sm btn-icon" onClick={copyToken} title="Copy Device Token">
                  {copied ? <Check size={14} color="var(--green-dark)" /> : <Copy size={14} />}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {device && !device.isReady && (
        <div className="alert alert-warning mb-4">
          <AlertCircle size={16} style={{ flexShrink: 0 }} />
          <span>
            This device is currently offline. Connect WhatsApp to load live groups and send new messages.
            Previously stored group chats remain readable below.
          </span>
        </div>
      )}

      <div className="stats-grid">
        <div className="stat-card">
          <div className="stat-icon green"><Users size={22} /></div>
          <div>
            <div className="stat-value">{groups.length}</div>
            <div className="stat-label">WhatsApp Groups</div>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-icon blue"><MessageCircle size={22} /></div>
          <div>
            <div className="stat-value">{totalMessages}</div>
            <div className="stat-label">Stored Group Messages</div>
          </div>
        </div>
        <div className="stat-card">
          <div className={`stat-icon ${device?.isReady ? 'green' : 'orange'}`}>
            <Smartphone size={22} />
          </div>
          <div>
            <div className="stat-value" style={{ fontSize: 18 }}>
              {device?.isReady ? 'Connected' : 'Offline'}
            </div>
            <div className="stat-label">Connection Status</div>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <span className="card-title">
            <Users size={16} style={{ marginRight: 6, verticalAlign: 'middle' }} />
            WhatsApp Groups
            <span className="badge pending" style={{ marginLeft: 8 }}>{filteredGroups.length}</span>
          </span>
          <div style={{ position: 'relative' }}>
            <Search
              size={14}
              style={{
                position: 'absolute',
                left: 10,
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--text-muted)',
              }}
            />
            <input
              className="form-control"
              style={{ paddingLeft: 32, width: 220 }}
              placeholder="Search groups…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>

        {filteredGroups.length === 0 ? (
          <div className="empty-state">
            <Users size={44} />
            <p>
              {search.trim()
                ? 'No groups match your search.'
                : device?.isReady
                  ? 'No WhatsApp groups found on this device.'
                  : 'No groups available yet. Connect the device to fetch groups.'}
            </p>
          </div>
        ) : (
          <div className="group-list">
            {filteredGroups.map((g) => (
              <div
                key={g.id}
                className="group-list-item"
                role="button"
                tabIndex={0}
                onClick={() => navigate(rolePath(`/devices/${token}/groups/${encodeURIComponent(g.id)}`), { state: { device, group: g } })}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    navigate(rolePath(`/devices/${token}/groups/${encodeURIComponent(g.id)}`), { state: { device, group: g } });
                  }
                }}
              >
                <div className="group-avatar" style={{ background: groupColor(g.id) }}>
                  {(g.subject || 'G')[0].toUpperCase()}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="flex items-center gap-2">
                    <span className="group-name">{g.subject || g.id}</span>
                    {g.announce && (
                      <span className="badge pending" style={{ fontSize: 10 }} title="Only admins can send messages">
                        <Lock size={10} /> Admins only
                      </span>
                    )}
                  </div>
                  <div className="group-preview">
                    {g.lastMessage
                      ? `${g.lastFromMe ? 'You' : (g.lastSender || 'Member')}: ${g.lastMessage}`
                      : (g.description || 'No messages synced yet — open to start chatting')}
                  </div>
                </div>
                <div className="group-meta">
                  {g.lastMessageAt && (
                    <span className="text-muted text-sm">{formatTime(g.lastMessageAt)}</span>
                  )}
                  <div className="flex gap-2 items-center">
                    {g.participantCount > 0 && (
                      <span className="badge pending" style={{ fontSize: 10.5 }}>
                        <Users size={10} /> {g.participantCount}
                      </span>
                    )}
                    {g.messageCount > 0 && (
                      <span className="badge sent" style={{ fontSize: 10.5 }}>
                        {g.messageCount} msgs
                      </span>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
