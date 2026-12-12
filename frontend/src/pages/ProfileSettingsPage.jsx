import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, Lock, LogOut, Play, Save, Shield, Sliders } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/Toast';

export default function ProfileSettingsPage() {
  const { user, profile, preferences, updateUserProfile, updateUserPreferences, changePassword, logout } = useAuth();
  const { addToast } = useToast();
  const navigate = useNavigate();

  const [displayName, setDisplayName] = useState('');
  const [bio, setBio] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);

  const [theme, setTheme] = useState('obsidian-gold');
  const [language, setLanguage] = useState('English (US)');
  const [notifications, setNotifications] = useState({
    task_alerts: true,
    weekly_digest: true,
    new_tools: false,
  });
  const [privacy, setPrivacy] = useState({
    exclude_training: true,
    encrypted_memory: true,
    auto_archive_90d: false,
  });
  const [savingPrefs, setSavingPrefs] = useState(false);

  useEffect(() => {
    if (profile) {
      setDisplayName(profile.display_name || '');
      setBio(profile.bio || '');
    } else if (user) {
      setDisplayName(user.displayName || '');
    }
  }, [profile, user]);

  useEffect(() => {
    if (preferences) {
      setTheme(preferences.theme || 'obsidian-gold');
      setLanguage(preferences.language || 'English (US)');
      if (preferences.notifications) setNotifications(preferences.notifications);
      if (preferences.privacy) setPrivacy(preferences.privacy);
    }
  }, [preferences]);

  const email = profile?.email || user?.email || '';
  const avatarSrc = profile?.photo_url || user?.photoURL || '/assets/default-avatar.jpg';

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    if (!displayName.trim()) {
      addToast('Display name cannot be empty.', 'error');
      return;
    }
    setSavingProfile(true);
    try {
      await updateUserProfile({ display_name: displayName.trim(), bio: bio.trim() });
      addToast('Profile updated.', 'success');
    } catch (err) {
      addToast(err?.response?.data?.detail || err.message || 'Failed to update profile.', 'error');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    if (!currentPassword || newPassword.length < 6) {
      addToast('Enter your current password and a new password (min 6 characters).', 'error');
      return;
    }
    setSavingPassword(true);
    try {
      await changePassword({ currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      addToast('Password updated successfully.', 'success');
    } catch (err) {
      addToast(err?.message?.replace('Firebase: ', '') || 'Could not change password.', 'error');
    } finally {
      setSavingPassword(false);
    }
  };

  const persistPreferences = async (patch) => {
    setSavingPrefs(true);
    try {
      await updateUserPreferences(patch);
      addToast('Preferences saved.', 'success');
    } catch (err) {
      addToast(err?.response?.data?.detail || 'Failed to save preferences.', 'error');
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <main className="flex-1 min-w-0 px-gutter-md py-gutter-lg md:px-gutter-xl md:py-gutter-xl pb-24 lg:pb-gutter-xl">
      <div className="max-w-4xl mx-auto flex flex-col gap-gutter-lg">
        {/* Header */}
        <header>
          <h1 className="font-headline text-headline-lg-mobile md:text-headline-lg text-on-surface">
            Profile &amp; Settings
          </h1>
          <p className="text-body-md text-on-surface-variant">
            Manage your account identity, security, workspace preferences, and privacy controls.
          </p>
        </header>

        {/* Section 1: Profile Identity */}
        <form
          onSubmit={handleSaveProfile}
          className="bg-surface border border-outline-variant rounded-xl p-gutter-lg flex flex-col gap-gutter-lg"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-md border-b border-outline-variant pb-gutter-md">
            <div className="flex items-center gap-gutter-md">
              <img
                src={avatarSrc}
                alt={displayName || 'User'}
                onError={(e) => {
                  e.currentTarget.src = '/assets/default-avatar.jpg';
                }}
                className="w-16 h-16 rounded-full object-cover border-2 border-primary"
              />
              <div>
                <h2 className="font-title text-title-lg text-on-surface">{displayName || 'Luffy User'}</h2>
                <p className="text-body-md text-on-surface-variant">{email}</p>
                <span className="inline-block mt-1 px-2.5 py-0.5 rounded-full bg-primary-container text-on-primary-container font-label text-label-sm">
                  Luffy AI {profile?.plan || 'Pro'} Member
                </span>
              </div>
            </div>
            <button
              type="submit"
              disabled={savingProfile}
              className="self-start sm:self-auto inline-flex items-center gap-gutter-xs px-gutter-md py-2 rounded-md bg-gradient-to-r from-primary to-secondary text-on-primary font-label text-label-md hover:opacity-90 disabled:opacity-60"
            >
              <Save className="w-4 h-4" />
              <span>{savingProfile ? 'Saving...' : 'Save Profile'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-md">
            <label className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md text-on-surface">Full Name</span>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full rounded-md bg-surface-container-low border border-outline-variant px-gutter-md py-2.5 text-body-md text-on-surface focus:border-primary focus:ring-1 focus:ring-primary focus:outline-none"
              />
            </label>
            <label className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md text-on-surface">Email Address</span>
              <input
                type="email"
                value={email}
                disabled
                className="w-full rounded-md bg-surface-container-low border border-outline-variant px-gutter-md py-2.5 text-body-md text-on-surface-variant opacity-80 cursor-not-allowed"
              />
            </label>
          </div>

          <label className="flex flex-col gap-gutter-xs">
            <span className="font-label text-label-md text-on-surface">Bio / Workspace Role</span>
            <input
              type="text"
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="e.g., Full-Stack Engineer exploring AI workflows"
              className="w-full rounded-md bg-surface-container-low border border-outline-variant px-gutter-md py-2.5 text-body-md text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:ring-1 focus:ring-primary focus:outline-none"
            />
          </label>
        </form>

        {/* Section 2: Security & Password */}
        <form
          onSubmit={handleChangePassword}
          className="bg-surface border border-outline-variant rounded-xl p-gutter-lg flex flex-col gap-gutter-md"
        >
          <div className="flex items-center gap-gutter-sm">
            <Lock className="w-4 h-4 text-primary" />
            <h2 className="font-title text-title-lg text-on-surface">Security &amp; Password</h2>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-md">
            <label className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md text-on-surface">Current Password</span>
              <input
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Enter current password"
                className="w-full rounded-md bg-surface-container-low border border-outline-variant px-gutter-md py-2.5 text-body-md text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:ring-1 focus:ring-primary focus:outline-none"
              />
            </label>
            <label className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md text-on-surface">New Password</span>
              <input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Enter new password"
                className="w-full rounded-md bg-surface-container-low border border-outline-variant px-gutter-md py-2.5 text-body-md text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:ring-1 focus:ring-primary focus:outline-none"
              />
            </label>
          </div>
          <div>
            <button
              type="submit"
              disabled={savingPassword}
              className="inline-flex items-center gap-gutter-xs px-gutter-md py-2 rounded-md bg-gradient-to-r from-primary to-secondary text-on-primary font-label text-label-md hover:opacity-90 disabled:opacity-60"
            >
              <span>{savingPassword ? 'Updating...' : 'Change Password'}</span>
            </button>
          </div>
        </form>

        {/* Section 3: Account Preferences */}
        <section className="bg-surface border border-outline-variant rounded-xl p-gutter-lg flex flex-col gap-gutter-md">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-gutter-sm">
              <Sliders className="w-4 h-4 text-primary" />
              <h2 className="font-title text-title-lg text-on-surface">Account Preferences</h2>
            </div>
            {savingPrefs && <span className="text-label-sm text-primary">Saving...</span>}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-md">
            <label className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md text-on-surface">Theme Selection</span>
              <select
                value={theme}
                onChange={(e) => {
                  const next = e.target.value;
                  setTheme(next);
                  persistPreferences({ theme: next });
                }}
                className="w-full rounded-md bg-surface-container-low border border-outline-variant px-gutter-md py-2.5 text-body-md text-on-surface focus:border-primary focus:ring-1 focus:ring-primary focus:outline-none"
              >
                <option value="obsidian-gold">Obsidian Dark &amp; Gold (Default)</option>
                <option value="midnight-charcoal">Midnight Charcoal</option>
                <option value="high-contrast">High Contrast Dark</option>
              </select>
            </label>
            <label className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md text-on-surface">Language Selection</span>
              <select
                value={language}
                onChange={(e) => {
                  const next = e.target.value;
                  setLanguage(next);
                  persistPreferences({ language: next });
                }}
                className="w-full rounded-md bg-surface-container-low border border-outline-variant px-gutter-md py-2.5 text-body-md text-on-surface focus:border-primary focus:ring-1 focus:ring-primary focus:outline-none"
              >
                <option>English (US)</option>
                <option>Japanese</option>
                <option>Spanish</option>
                <option>French</option>
                <option>German</option>
              </select>
            </label>
          </div>
        </section>

        {/* Section 4: Notification & Privacy Settings */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-lg">
          <section className="bg-surface border border-outline-variant rounded-xl p-gutter-lg flex flex-col gap-gutter-md">
            <div className="flex items-center gap-gutter-sm">
              <Bell className="w-4 h-4 text-primary" />
              <h2 className="font-title text-title-lg text-on-surface">Notification Settings</h2>
            </div>
            <div className="flex flex-col gap-gutter-sm">
              {[
                { key: 'task_alerts', label: 'Long-task completion alerts' },
                { key: 'weekly_digest', label: 'Weekly Topic Analytics digest' },
                { key: 'new_tools', label: 'New AI tool releases' },
              ].map((item) => (
                <label key={item.key} className="flex items-center justify-between gap-gutter-sm py-1.5 cursor-pointer">
                  <span className="text-body-md text-on-surface">{item.label}</span>
                  <input
                    type="checkbox"
                    checked={Boolean(notifications[item.key])}
                    onChange={(e) => {
                      const next = { ...notifications, [item.key]: e.target.checked };
                      setNotifications(next);
                      persistPreferences({ notifications: next });
                    }}
                    className="w-5 h-5 rounded-sm bg-surface-container-low border-outline text-primary focus:ring-primary"
                  />
                </label>
              ))}
            </div>
          </section>

          <section className="bg-surface border border-outline-variant rounded-xl p-gutter-lg flex flex-col gap-gutter-md">
            <div className="flex items-center gap-gutter-sm">
              <Shield className="w-4 h-4 text-primary" />
              <h2 className="font-title text-title-lg text-on-surface">Privacy Settings</h2>
            </div>
            <div className="flex flex-col gap-gutter-sm">
              {[
                { key: 'exclude_training', label: 'Exclude chats from model training' },
                { key: 'encrypted_memory', label: 'Encrypted workspace memory' },
                { key: 'auto_archive_90d', label: 'Auto-archive chats after 90 days' },
              ].map((item) => (
                <label key={item.key} className="flex items-center justify-between gap-gutter-sm py-1.5 cursor-pointer">
                  <span className="text-body-md text-on-surface">{item.label}</span>
                  <input
                    type="checkbox"
                    checked={Boolean(privacy[item.key])}
                    onChange={(e) => {
                      const next = { ...privacy, [item.key]: e.target.checked };
                      setPrivacy(next);
                      persistPreferences({ privacy: next });
                    }}
                    className="w-5 h-5 rounded-sm bg-surface-container-low border-outline text-primary focus:ring-primary"
                  />
                </label>
              ))}
            </div>
          </section>
        </div>

        {/* Session & Welcome Replay */}
        <section className="bg-surface border border-outline-variant rounded-xl p-gutter-lg flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-md">
          <div>
            <h2 className="font-title text-title-md text-on-surface">Session</h2>
            <p className="text-body-sm text-on-surface-variant">
              Replay the cinematic Luffy AI intro or sign out of your account on this device.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-gutter-sm">
            <button
              type="button"
              onClick={() => navigate('/welcome?replay=1')}
              className="inline-flex items-center justify-center gap-gutter-xs px-gutter-md py-2.5 rounded-md bg-surface-container-high border border-outline-variant text-on-surface font-label hover:border-primary hover:text-primary transition-colors"
            >
              <Play className="w-4 h-4" />
              <span className="text-label-md">Replay Intro</span>
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center justify-center gap-gutter-sm px-gutter-lg py-2.5 rounded-md bg-error text-on-error font-label hover:opacity-90 transition-opacity"
            >
              <LogOut className="w-4 h-4" />
              <span className="text-label-lg">Log Out</span>
            </button>
          </div>
        </section>
      </div>
    </main>
  );
}
