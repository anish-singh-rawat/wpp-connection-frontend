import { useEffect, useState, useCallback, useRef } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import {
  ArrowLeft, Send, RefreshCw, Users, Lock, MessageCircle, AlertCircle,
  FileText, Download, ExternalLink, Mic, Volume2, X, Image as ImageIcon,
  Play, Video, Trash2, Clock, Cloud,
} from 'lucide-react';
import { getGroupMessages, sendGroupMessage, getGroupMediaUrl, deleteGroupMedia } from '../api';
import { useRolePath } from '../hooks/useRolePath';
import StatusBadge from '../components/StatusBadge';
import socket, { subscribeDevice } from '../socket';
import toast from 'react-hot-toast';

function formatMessageTime(ts) {
  if (!ts) return '';
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatDateLabel(ts) {
  const d = new Date(ts);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);

  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return d.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
}

function formatFileSize(bytes) {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDuration(seconds) {
  if (!seconds || seconds <= 0) return '';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

const PLACEHOLDER_BODIES = new Set([
  '[Image]', '[Image deleted]', '[Deleted by sender]', '[Sticker]', '[Video]', '[Audio]', '[Voice message]', '[Document]',
]);

function formatUploadSchedule(uploadAt) {
  if (!uploadAt) return 'Scheduled for Google Bucket';
  const target = new Date(uploadAt).getTime();
  const diffMin = Math.ceil((target - Date.now()) / 60000);
  const timeText = new Date(uploadAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (diffMin <= 0) return `Uploading soon (${timeText})`;
  return `Scheduled for Google Bucket in ~${diffMin} min (${timeText})`;
}

function MessageMedia({ msg, token, groupId, isReady, deletingId, onPreview, onDelete }) {
  const [loaded, setLoaded] = useState(false);

  const gcsStatus = msg.gcsUploadStatus || 'none';
  if (gcsStatus === 'revoked') {
    return (
      <div className="chat-gcs-status revoked">
        <AlertCircle size={13} />
        <span>Image deleted by sender before upload</span>
      </div>
    );
  }
  if (gcsStatus === 'deleted') {
    return (
      <div className="chat-gcs-status deleted">
        <Trash2 size={13} />
        <span>Image deleted from Google Bucket &amp; database</span>
      </div>
    );
  }

  if (!msg.hasMedia && !msg.gcsUrl) return null;

  const mime = (msg.mediaMimeType || '').toLowerCase();
  const type = msg.type || '';
  const isImage = type === 'image' || type === 'sticker' || mime.startsWith('image/');
  const isAudio = type === 'voice' || type === 'audio' || mime.startsWith('audio/');
  const isVideo = type === 'video' || mime.startsWith('video/');
  const isPdf = type === 'pdf' || mime === 'application/pdf' || (msg.mediaFileName || '').toLowerCase().endsWith('.pdf');

  const inlineUrl = msg.gcsUrl || getGroupMediaUrl(token, groupId, msg.messageId, false);
  const downloadUrl = msg.gcsUrl || getGroupMediaUrl(token, groupId, msg.messageId, true);
  const metaParts = [];
  if (msg.mediaDuration > 0) metaParts.push(formatDuration(msg.mediaDuration));
  if (msg.mediaSize > 0) metaParts.push(formatFileSize(msg.mediaSize));

  if (isImage && type === 'image' && gcsStatus === 'uploaded' && msg.gcsUrl) {
    const isDeleting = deletingId === msg.messageId;
    return (
      <div className="chat-gcs-image-wrap">
        <button
          type="button"
          className="chat-image-btn"
          onClick={() =>
            onPreview({
              kind: 'image',
              url: msg.gcsUrl,
              downloadUrl: msg.gcsUrl,
              name: msg.mediaFileName || 'Image',
              canDelete: true,
              messageId: msg.messageId,
            })
          }
          title="Click to view full image"
        >
          <img src={msg.gcsUrl} alt={msg.mediaFileName || 'Image'} className="chat-media-image" />
        </button>
        <div className="chat-gcs-bar">
          <span className="chat-gcs-badge">
            <Cloud size={12} /> Google Bucket
          </span>
          <div className="flex items-center gap-1">
            <a
              href={msg.gcsUrl}
              target="_blank"
              rel="noreferrer"
              className="btn btn-secondary btn-sm btn-icon"
              title="Open image"
            >
              <ExternalLink size={13} />
            </a>
            <button
              type="button"
              className="btn btn-danger btn-sm btn-icon"
              disabled={isDeleting}
              onClick={() => onDelete(msg.messageId)}
              title="Delete from Google Bucket & Database"
            >
              {isDeleting ? (
                <span className="spinner" style={{ width: 12, height: 12 }} />
              ) : (
                <Trash2 size={13} />
              )}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (isImage) {
    if (!loaded) {
      return (
        <div>
          <div className="chat-media-doc">
            <div className="chat-doc-icon">
              <ImageIcon size={20} />
            </div>
            <div className="chat-doc-info">
              <div className="chat-doc-name">{type === 'sticker' ? 'Sticker' : (msg.mediaFileName || 'Image')}</div>
              <div className="chat-doc-meta">
                {(mime.split('/')[1] || 'IMAGE').toUpperCase()}
                {metaParts.length > 0 ? ` • ${metaParts.join(' • ')}` : ''}
              </div>
            </div>
            <div className="chat-doc-actions">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={!isReady}
                onClick={() => setLoaded(true)}
              >
                View
              </button>
              <a
                href={downloadUrl}
                download={msg.mediaFileName || undefined}
                className="btn btn-secondary btn-sm btn-icon"
                title="Download"
                onClick={(e) => { if (!isReady) e.preventDefault(); }}
              >
                <Download size={14} />
              </a>
            </div>
          </div>
          {gcsStatus === 'pending' && (
            <div className="chat-gcs-status pending">
              <Clock size={12} />
              <span>{formatUploadSchedule(msg.gcsUploadAt)}</span>
            </div>
          )}
          {gcsStatus === 'uploading' && (
            <div className="chat-gcs-status uploading">
              <span className="spinner" style={{ width: 12, height: 12 }} />
              <span>Uploading to Google Bucket…</span>
            </div>
          )}
          {gcsStatus === 'failed' && (
            <div className="chat-gcs-status failed" title={msg.gcsError || 'Upload failed'}>
              <AlertCircle size={12} />
              <span>Bucket upload failed</span>
            </div>
          )}
        </div>
      );
    }

    return (
      <button
        type="button"
        className={`chat-image-btn${type === 'sticker' ? ' sticker' : ''}`}
        onClick={() => onPreview({ kind: 'image', url: inlineUrl, downloadUrl, name: msg.mediaFileName || 'Image' })}
        title="Click to view full image"
      >
        <img
          src={inlineUrl}
          alt={msg.mediaFileName || 'Image'}
          className={`chat-media-image${type === 'sticker' ? ' sticker' : ''}`}
        />
      </button>
    );
  }

  if (isAudio) {
    if (!loaded) {
      return (
        <div className="chat-media-doc">
          <div className="chat-doc-icon" style={{ background: 'rgba(37,211,102,.15)', color: 'var(--green-dark)' }}>
            {type === 'voice' ? <Mic size={20} /> : <Volume2 size={20} />}
          </div>
          <div className="chat-doc-info">
            <div className="chat-doc-name">{type === 'voice' ? 'Voice message' : (msg.mediaFileName || 'Audio')}</div>
            <div className="chat-doc-meta">
              {metaParts.length > 0 ? metaParts.join(' • ') : 'AUDIO'}
            </div>
          </div>
          <div className="chat-doc-actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={!isReady}
              onClick={() => setLoaded(true)}
            >
              <Play size={13} /> Play
            </button>
            <a
              href={downloadUrl}
              download={msg.mediaFileName || undefined}
              className="btn btn-secondary btn-sm btn-icon"
              title="Download"
              onClick={(e) => { if (!isReady) e.preventDefault(); }}
            >
              <Download size={14} />
            </a>
          </div>
        </div>
      );
    }

    return (
      <div className="chat-media-audio">
        <div className="chat-audio-header">
          {type === 'voice' ? <Mic size={14} /> : <Volume2 size={14} />}
          <span>{type === 'voice' ? 'Voice message' : (msg.mediaFileName || 'Audio')}</span>
          {msg.mediaDuration > 0 && (
            <span className="chat-media-meta">{formatDuration(msg.mediaDuration)}</span>
          )}
        </div>
        <audio controls autoPlay preload="metadata" src={inlineUrl} className="chat-audio-player" />
      </div>
    );
  }

  if (isVideo) {
    if (!loaded) {
      return (
        <div className="chat-media-doc">
          <div className="chat-doc-icon">
            <Video size={20} />
          </div>
          <div className="chat-doc-info">
            <div className="chat-doc-name">{msg.mediaFileName || 'Video'}</div>
            <div className="chat-doc-meta">
              {metaParts.length > 0 ? metaParts.join(' • ') : 'VIDEO'}
            </div>
          </div>
          <div className="chat-doc-actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={!isReady}
              onClick={() => setLoaded(true)}
            >
              <Play size={13} /> Play
            </button>
            <a
              href={downloadUrl}
              download={msg.mediaFileName || undefined}
              className="btn btn-secondary btn-sm btn-icon"
              title="Download"
              onClick={(e) => { if (!isReady) e.preventDefault(); }}
            >
              <Download size={14} />
            </a>
          </div>
        </div>
      );
    }

    return (
      <div className="chat-media-video-wrap">
        <video controls autoPlay preload="metadata" src={inlineUrl} className="chat-media-video" />
      </div>
    );
  }

  return (
    <div className={`chat-media-doc${isPdf ? ' pdf' : ''}`}>
      <div className={`chat-doc-icon${isPdf ? ' pdf' : ''}`}>
        <FileText size={20} />
      </div>
      <div className="chat-doc-info">
        <div className="chat-doc-name">{msg.mediaFileName || (isPdf ? 'Document.pdf' : 'Document')}</div>
        <div className="chat-doc-meta">
          {isPdf ? 'PDF' : 'FILE'}
          {msg.mediaSize > 0 ? ` • ${formatFileSize(msg.mediaSize)}` : ''}
        </div>
      </div>
      <div className="chat-doc-actions">
        {isPdf && (
          <button
            type="button"
            className="btn btn-secondary btn-sm btn-icon"
            title="Preview PDF"
            disabled={!isReady}
            onClick={() => onPreview({ kind: 'pdf', url: inlineUrl, downloadUrl, name: msg.mediaFileName || 'Document.pdf' })}
          >
            <ExternalLink size={14} />
          </button>
        )}
        <a
          href={downloadUrl}
          download={msg.mediaFileName || undefined}
          className="btn btn-secondary btn-sm btn-icon"
          title="Download"
          onClick={(e) => { if (!isReady) e.preventDefault(); }}
        >
          <Download size={14} />
        </a>
      </div>
    </div>
  );
}

export default function GroupChat() {
  const { token, groupId: rawGroupId } = useParams();
  const groupId = decodeURIComponent(rawGroupId || '');
  const navigate = useNavigate();
  const location = useLocation();
  const rolePath = useRolePath();

  const [device, setDevice] = useState(location.state?.device || null);
  const [group, setGroup] = useState(location.state?.group || null);
  const [messages, setMessages] = useState([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [previewMedia, setPreviewMedia] = useState(null);
  const [deletingMediaId, setDeletingMediaId] = useState(null);

  const bottomRef = useRef(null);
  const chatBodyRef = useRef(null);
  const wasConnectedRef = useRef(socket.connected);

  const scrollToBottom = useCallback((behavior = 'auto') => {
    requestAnimationFrame(() => {
      bottomRef.current?.scrollIntoView({ behavior });
    });
  }, []);

  const loadMessages = useCallback(async (silent = false) => {
    if (!token || !groupId) return;
    if (!silent) setLoading(true);
    try {
      const data = await getGroupMessages(token, groupId, 100);
      setDevice(data.device || null);
      setGroup(data.group || null);
      if (silent) {
        setMessages((prev) => {
          const incoming = data.messages || [];
          if (incoming.length === 0) return prev;
          const map = new Map(prev.map((m) => [m.messageId, m]));
          let added = false;
          for (const m of incoming) {
            const existing = map.get(m.messageId);
            if (!existing) {
              map.set(m.messageId, m);
              added = true;
            } else if (
              (!existing.mediaReady && m.mediaReady) ||
              existing.gcsUploadStatus !== m.gcsUploadStatus ||
              existing.gcsUrl !== m.gcsUrl
            ) {
              map.set(m.messageId, { ...existing, ...m });
              added = true;
            }
          }
          if (!added) return prev;
          return Array.from(map.values()).sort(
            (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
          );
        });
      } else {
        setMessages(data.messages || []);
        setHasMore(Boolean(data.hasMore));
        scrollToBottom('auto');
      }
    } catch (err) {
      if (!silent) toast.error(err.message);
    } finally {
      if (!silent) setLoading(false);
    }
  }, [token, groupId, scrollToBottom]);

  useEffect(() => {
    loadMessages(false);
  }, [loadMessages]);

  const loadOlder = async () => {
    if (!messages.length || loadingOlder) return;
    const oldest = messages[0].timestamp;
    const container = chatBodyRef.current;
    const prevHeight = container?.scrollHeight || 0;

    setLoadingOlder(true);
    try {
      const data = await getGroupMessages(token, groupId, 100, oldest);
      setMessages((prev) => {
        const existing = new Set(prev.map((m) => m.messageId));
        const older = (data.messages || []).filter((m) => !existing.has(m.messageId));
        return [...older, ...prev];
      });
      setHasMore(Boolean(data.hasMore));
      requestAnimationFrame(() => {
        if (container) {
          container.scrollTop = container.scrollHeight - prevHeight;
        }
      });
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoadingOlder(false);
    }
  };

  useEffect(() => {
    if (!token || !groupId) return;

    const unsubscribe = subscribeDevice(token);

    const onConnect = () => {
      if (!wasConnectedRef.current) {
        loadMessages(true);
      }
      wasConnectedRef.current = true;
    };

    const onDisconnect = () => {
      wasConnectedRef.current = false;
    };

    const onGroupMessage = ({ token: t, message }) => {
      if (t !== token || !message || message.groupJid !== groupId) return;
      setMessages((prev) => {
        if (prev.some((m) => m.messageId === message.messageId)) return prev;
        return [...prev, message];
      });
      scrollToBottom('smooth');
    };

    const onGroupMedia = ({ token: t, media }) => {
      if (t !== token || !media || media.groupJid !== groupId) return;
      setMessages((prev) =>
        prev.map((m) =>
          m.messageId === media.messageId
            ? {
                ...m,
                ...(media.body !== undefined ? { body: media.body } : {}),
                ...(media.hasMedia !== undefined ? { hasMedia: media.hasMedia } : {}),
                ...(media.hasGcsFile !== undefined ? { hasGcsFile: media.hasGcsFile } : {}),
                ...(media.mediaReady !== undefined ? { mediaReady: media.mediaReady } : {}),
                ...(media.mediaMimeType ? { mediaMimeType: media.mediaMimeType } : {}),
                ...(media.mediaFileName ? { mediaFileName: media.mediaFileName } : {}),
                ...(media.mediaSize ? { mediaSize: media.mediaSize } : {}),
                ...(media.mediaDuration ? { mediaDuration: media.mediaDuration } : {}),
                ...(media.gcsUrl !== undefined ? { gcsUrl: media.gcsUrl } : {}),
                ...(media.gcsUploadStatus !== undefined ? { gcsUploadStatus: media.gcsUploadStatus } : {}),
                ...(media.gcsUploadAt !== undefined ? { gcsUploadAt: media.gcsUploadAt } : {}),
                ...(media.gcsUploadedAt !== undefined ? { gcsUploadedAt: media.gcsUploadedAt } : {}),
                ...(media.gcsError !== undefined ? { gcsError: media.gcsError } : {}),
              }
            : m
        )
      );
      if (media.gcsUploadStatus === 'deleted' || media.gcsUploadStatus === 'revoked') {
        setPreviewMedia((curr) => (curr?.messageId === media.messageId ? null : curr));
      }
    };

    const onGroupsSynced = ({ token: t }) => {
      if (t !== token) return;
      loadMessages(true);
    };

    const onStatus = ({ token: t, status, isReady }) => {
      if (t !== token) return;
      setDevice((prev) => (prev ? { ...prev, status, isReady: Boolean(isReady) } : prev));
    };

    const onConnected = ({ token: t }) => {
      if (t !== token) return;
      setDevice((prev) => (prev ? { ...prev, status: 'connected', isReady: true } : prev));
      loadMessages(true);
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('group:message', onGroupMessage);
    socket.on('group:media', onGroupMedia);
    socket.on('groups:synced', onGroupsSynced);
    socket.on('device:status', onStatus);
    socket.on('device:connected', onConnected);

    return () => {
      unsubscribe();
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('group:message', onGroupMessage);
      socket.off('group:media', onGroupMedia);
      socket.off('groups:synced', onGroupsSynced);
      socket.off('device:status', onStatus);
      socket.off('device:connected', onConnected);
    };
  }, [token, groupId, scrollToBottom, loadMessages]);

  const handleSend = async (e) => {
    e?.preventDefault();
    const content = text.trim();
    if (!content || sending || !device?.isReady) return;

    setSending(true);
    try {
      const data = await sendGroupMessage(token, groupId, content);
      const saved = data.message;
      setText('');
      if (saved) {
        setMessages((prev) => {
          if (prev.some((m) => m.messageId === saved.messageId)) return prev;
          return [...prev, saved];
        });
        scrollToBottom('smooth');
      }
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSending(false);
    }
  };

  const handleDeleteMedia = async (messageId) => {
    if (!confirm('Delete this image from both Google Bucket and database?')) return;
    setDeletingMediaId(messageId);
    try {
      const res = await deleteGroupMedia(token, groupId, messageId);
      const updated = res.data;
      setMessages((prev) =>
        prev.map((m) => (m.messageId === messageId ? { ...m, ...(updated || {}), gcsUrl: '', gcsUploadStatus: 'deleted', hasMedia: false, body: '[Image deleted]' } : m))
      );
      setPreviewMedia((curr) => (curr?.messageId === messageId ? null : curr));
      toast.success('Image deleted from Google Bucket & database.');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setDeletingMediaId(null);
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  let lastDate = '';

  return (
    <div className="group-chat-wrapper">
      <div className="card group-chat-card">
        <div className="card-header group-chat-header">
          <div className="flex items-center gap-3" style={{ minWidth: 0, flex: 1 }}>
            <button
              className="btn btn-secondary btn-sm btn-icon"
              onClick={() => navigate(rolePath(`/devices/${token}`))}
              title="Back to Device Groups"
            >
              <ArrowLeft size={16} />
            </button>
            <div className="group-avatar" style={{ width: 40, height: 40, fontSize: 16 }}>
              {(group?.subject || 'G')[0].toUpperCase()}
            </div>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div className="flex items-center gap-2" style={{ flexWrap: 'wrap' }}>
                <span className="card-title" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {group?.subject || groupId}
                </span>
                {group?.announce && (
                  <span className="badge pending" style={{ fontSize: 10 }}>
                    <Lock size={10} /> Admins only
                  </span>
                )}
              </div>
              <div className="text-muted text-sm flex items-center gap-3" style={{ flexWrap: 'wrap' }}>
                {group?.participantCount > 0 && (
                  <span className="flex items-center gap-1">
                    <Users size={12} /> {group.participantCount} members
                  </span>
                )}
                {device?.label && <span>Device: {device.label}</span>}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {device && <StatusBadge status={device.status} />}
            <button className="btn btn-secondary btn-sm btn-icon" onClick={() => loadMessages(false)} title="Refresh">
              <RefreshCw size={14} />
            </button>
          </div>
        </div>

        {device && !device.isReady && (
          <div className="alert alert-warning" style={{ margin: '12px 16px 0' }}>
            <AlertCircle size={15} style={{ flexShrink: 0 }} />
            <span>Device is offline. You can read stored messages, but sending is disabled until WhatsApp reconnects.</span>
          </div>
        )}

        <div className="group-chat-body" ref={chatBodyRef}>
          {loading ? (
            <div className="empty-state">
              <div className="spinner spinner-lg" />
            </div>
          ) : (
            <>
              {hasMore && (
                <div style={{ textAlign: 'center', marginBottom: 12 }}>
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={loadOlder}
                    disabled={loadingOlder}
                  >
                    {loadingOlder ? <><span className="spinner" style={{ width: 13, height: 13 }} /> Loading…</> : 'Load older messages'}
                  </button>
                </div>
              )}

              {messages.length === 0 ? (
                <div className="empty-state">
                  <MessageCircle size={40} />
                  <p>No messages stored for this group yet.</p>
                  <span className="text-muted text-sm">
                    New messages will appear here live. Send a message below to get started.
                  </span>
                </div>
              ) : (
                messages.map((msg) => {
                  const dateLabel = formatDateLabel(msg.timestamp);
                  const showDate = dateLabel !== lastDate;
                  lastDate = dateLabel;

                  return (
                    <div key={msg.messageId || msg._id}>
                      {showDate && (
                        <div className="chat-date-divider">
                          <span>{dateLabel}</span>
                        </div>
                      )}
                      <div className={`chat-row${msg.fromMe ? ' outgoing' : ' incoming'}`}>
                        <div className={`chat-bubble${msg.fromMe ? ' outgoing' : ' incoming'}${msg.hasMedia ? ' has-media' : ''}`}>
                          {!msg.fromMe && (
                            <div className="chat-sender">{msg.senderName || 'Member'}</div>
                          )}
                          <MessageMedia
                            msg={msg}
                            token={token}
                            groupId={groupId}
                            isReady={Boolean(device?.isReady)}
                            deletingId={deletingMediaId}
                            onPreview={setPreviewMedia}
                            onDelete={handleDeleteMedia}
                          />
                          {((!msg.hasMedia && !msg.gcsUrl && msg.gcsUploadStatus !== 'deleted' && msg.gcsUploadStatus !== 'revoked') ||
                            (!PLACEHOLDER_BODIES.has(msg.body) && msg.body !== msg.mediaFileName)) && (
                            <div className="chat-text">{msg.body}</div>
                          )}
                          <div className="chat-time">{formatMessageTime(msg.timestamp)}</div>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={bottomRef} />
            </>
          )}
        </div>

        <form className="group-chat-composer" onSubmit={handleSend}>
          <textarea
            className="form-control chat-input"
            rows={1}
            placeholder={device?.isReady ? 'Type a message… (Enter to send, Shift+Enter for new line)' : 'Device offline…'}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={!device?.isReady || sending}
          />
          <button
            type="submit"
            className="btn btn-primary"
            disabled={!device?.isReady || sending || !text.trim()}
            style={{ height: 42, paddingInline: 18 }}
          >
            {sending ? <span className="spinner" style={{ width: 16, height: 16 }} /> : <Send size={16} />}
            Send
          </button>
        </form>
      </div>

      {previewMedia && (
        <div className="modal-overlay" onClick={() => setPreviewMedia(null)}>
          <div
            className={`modal${previewMedia.kind === 'pdf' ? ' media-modal-pdf' : ' media-modal-image'}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <span className="modal-title" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {previewMedia.name}
              </span>
              <div className="flex items-center gap-2">
                {previewMedia.canDelete && previewMedia.messageId && (
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    disabled={deletingMediaId === previewMedia.messageId}
                    onClick={() => handleDeleteMedia(previewMedia.messageId)}
                  >
                    <Trash2 size={14} /> Delete
                  </button>
                )}
                <a
                  href={previewMedia.downloadUrl}
                  download={previewMedia.name}
                  className="btn btn-primary btn-sm"
                >
                  <Download size={14} /> Download
                </a>
                <a
                  href={previewMedia.url}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-secondary btn-sm btn-icon"
                  title="Open in new tab"
                >
                  <ExternalLink size={14} />
                </a>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm btn-icon"
                  onClick={() => setPreviewMedia(null)}
                  title="Close"
                >
                  <X size={15} />
                </button>
              </div>
            </div>
            <div className="media-modal-body">
              {previewMedia.kind === 'image' ? (
                <img src={previewMedia.url} alt={previewMedia.name} className="media-modal-img" />
              ) : (
                <iframe src={previewMedia.url} title={previewMedia.name} className="media-modal-iframe" />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
