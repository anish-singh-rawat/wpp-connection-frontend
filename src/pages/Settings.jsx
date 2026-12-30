import { useEffect, useState, useCallback } from 'react';
import { Settings as SettingsIcon, Save, Cloud, AlertCircle, CheckCircle, Clock, RefreshCw } from 'lucide-react';
import { getSettings, updateSettings } from '../api';
import { useAuth } from '../context/AuthContext';
import toast from 'react-hot-toast';

const PRESETS = [0, 1, 2, 5, 10, 15, 30, 60];

export default function Settings() {
  const { isSuperAdmin } = useAuth();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(null);
  const [delayMinutes, setDelayMinutes] = useState(5);
  const [customers, setCustomers] = useState([]);
  const [drafts, setDrafts] = useState({});

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await getSettings();
      const data = res.data || {};

      if (isSuperAdmin) {
        const list = data.customers || [];
        setCustomers(list);
        const map = {};
        for (const c of list) {
          map[c._id] = String(c.groupImageUploadDelayMinutes ?? 5);
        }
        setDrafts(map);
      } else if (data.setting) {
        setDelayMinutes(data.setting.groupImageUploadDelayMinutes ?? 5);
      }
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  }, [isSuperAdmin]);

  useEffect(() => {
    load();
  }, [load]);

  const handleSaveOwn = async (e) => {
    e.preventDefault();
    const parsed = Number(delayMinutes);
    if (!Number.isInteger(parsed) || parsed < 0 || parsed > 1440) {
      toast.error('Please enter a whole number between 0 and 1440 minutes.');
      return;
    }

    setSaving('self');
    try {
      const res = await updateSettings({ groupImageUploadDelayMinutes: parsed });
      setDelayMinutes(res.data?.setting?.groupImageUploadDelayMinutes ?? parsed);
      toast.success('Settings saved!');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(null);
    }
  };

  const handleSaveCustomer = async (customerId) => {
    const parsed = Number(drafts[customerId]);
    if (!Number.isInteger(parsed) || parsed < 0 || parsed > 1440) {
      toast.error('Enter a whole number between 0 and 1440 minutes.');
      return;
    }

    setSaving(customerId);
    try {
      const res = await updateSettings({
        customerId,
        groupImageUploadDelayMinutes: parsed,
      });
      const savedDelay = res.data?.setting?.groupImageUploadDelayMinutes ?? parsed;
      setCustomers((prev) =>
        prev.map((c) =>
          c._id === customerId ? { ...c, groupImageUploadDelayMinutes: savedDelay } : c
        )
      );
      setDrafts((prev) => ({ ...prev, [customerId]: String(savedDelay) }));
      toast.success('Customer setting updated!');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(null);
    }
  };

  if (loading) {
    return (
      <div className="empty-state">
        <div className="spinner spinner-lg" />
      </div>
    );
  }

  return (
    <div style={{ maxWidth: isSuperAdmin ? 920 : 620, margin: '0 auto' }}>

      {!isSuperAdmin ? (
        <div className="card">
          <div className="card-header">
            <span className="card-title">
              <Cloud size={16} style={{ marginRight: 6, verticalAlign: 'middle' }} />
              Group Image Upload Delay
            </span>
          </div>
          <div className="card-body">
            <p className="text-muted text-sm mb-4">
              Choose how many minutes to wait after an image arrives in any WhatsApp group connected to your account
              before uploading it to the Google Cloud Bucket and showing it in the UI.
              If the sender deletes the image during this wait window, it will not be uploaded.
            </p>

            <form onSubmit={handleSaveOwn}>
              <div className="form-group">
                <label className="form-label">Wait Time (minutes)</label>
                <div className="flex items-center gap-3">
                  <input
                    className="form-control"
                    type="number"
                    min="0"
                    max="1440"
                    step="1"
                    style={{ maxWidth: 160 }}
                    value={delayMinutes}
                    onChange={(e) => setDelayMinutes(e.target.value)}
                    required
                  />
                  <span className="text-muted text-sm flex items-center gap-1">
                    <Clock size={14} />
                    {Number(delayMinutes) === 0
                      ? 'Uploads immediately'
                      : `Waits ${delayMinutes} min before upload`}
                  </span>
                </div>
                <div className="form-hint">Allowed range: 0 to 1440 minutes (24 hours).</div>
              </div>

              <div className="preset-pills mb-6">
                {PRESETS.map((m) => (
                  <button
                    key={m}
                    type="button"
                    className={`btn btn-sm ${Number(delayMinutes) === m ? 'btn-primary' : 'btn-secondary'}`}
                    onClick={() => setDelayMinutes(m)}
                  >
                    {m === 0 ? 'Instant' : `${m} min`}
                  </button>
                ))}
              </div>

              <button type="submit" className="btn btn-primary" disabled={saving === 'self'}>
                {saving === 'self' ? (
                  <>
                    <span className="spinner" style={{ width: 14, height: 14 }} /> Saving…
                  </>
                ) : (
                  <>
                    <Save size={15} /> Save Settings
                  </>
                )}
              </button>
            </form>
          </div>
        </div>
      ) : (
        <div className="card">
          <div className="card-header">
            <span className="card-title">
              <SettingsIcon size={16} style={{ marginRight: 6, verticalAlign: 'middle' }} />
              Customer Google Bucket Upload Delays
            </span>
            <button className="btn btn-secondary btn-sm" onClick={load}>
              <RefreshCw size={14} /> Refresh
            </button>
          </div>
          {customers.length === 0 ? (
            <div className="empty-state">
              <Cloud size={40} />
              <p>No customers found.</p>
            </div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Customer</th>
                    <th>Email</th>
                    <th>Status</th>
                    <th>Upload Delay (minutes)</th>
                    <th style={{ textAlign: 'right' }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {customers.map((c) => {
                    const draft = drafts[c._id] ?? String(c.groupImageUploadDelayMinutes);
                    const changed = String(c.groupImageUploadDelayMinutes) !== String(draft);
                    return (
                      <tr key={c._id}>
                        <td style={{ fontWeight: 600 }}>{c.name}</td>
                        <td className="text-muted">{c.email}</td>
                        <td>
                          <span className={`badge ${c.status === 'active' ? 'sent' : 'failed'}`}>
                            <span className="badge-dot" />
                            {c.status}
                          </span>
                        </td>
                        <td>
                          <div className="flex items-center gap-2">
                            <input
                              className="form-control"
                              type="number"
                              min="0"
                              max="1440"
                              step="1"
                              style={{ width: 100 }}
                              value={draft}
                              onChange={(e) =>
                                setDrafts((prev) => ({ ...prev, [c._id]: e.target.value }))
                              }
                            />
                            <span className="text-muted text-sm">
                              {Number(draft) === 0 ? 'Instant' : 'min'}
                            </span>
                          </div>
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            disabled={saving === c._id || !changed}
                            onClick={() => handleSaveCustomer(c._id)}
                          >
                            {saving === c._id ? (
                              <span className="spinner" style={{ width: 13, height: 13 }} />
                            ) : (
                              <>
                                <Save size={13} /> Save
                              </>
                            )}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
