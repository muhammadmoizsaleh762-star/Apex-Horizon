import { useEffect, useState, type FormEvent } from 'react';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile as updateAuthProfile,
} from 'firebase/auth';
import {
  CheckCircle2,
  Clock,
  Flag,
  KeyRound,
  LogOut,
  Mail,
  ShieldCheck,
  Trophy,
  User,
  UserPlus,
  X,
} from 'lucide-react';
import {
  formatRaceTime,
  getLevelFromXp,
  getMapById,
  type PlayerProfile,
} from '../shared/gameData';
import { deriveRpFromCareerStats, getTierFromRp } from '../shared/ranking';
import { auth, googleProvider } from '../lib/firebase';
import {
  fetchOrCreateUserProfile,
  fetchRaceHistory,
  formatAuthError,
  sanitizeRacerName,
  type RaceHistoryItem,
} from '../lib/profileService';

type AuthMode = 'signin' | 'signup' | 'reset';

interface AuthModalProps {
  open: boolean;
  initialMode?: AuthMode;
  profile: PlayerProfile;
  onClose: () => void;
  onProfileLoaded: (profile: PlayerProfile) => void;
  onUpdateRacerName: (name: string) => void;
}

export function AuthModal({
  open,
  initialMode = 'signin',
  profile,
  onClose,
  onProfileLoaded,
  onUpdateRacerName,
}: AuthModalProps) {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [racerName, setRacerName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  // Account drawer state (signed in)
  const [editName, setEditName] = useState(profile.racerName);
  const [savedNameFlash, setSavedNameFlash] = useState(false);
  const [history, setHistory] = useState<RaceHistoryItem[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);

  const currentUser = auth.currentUser;
  const isSignedIn = Boolean(currentUser && !profile.isGuest);

  useEffect(() => {
    if (open) {
      setMode(initialMode);
      setError(null);
      setInfo(null);
      setEditName(profile.racerName);
    }
  }, [open, initialMode, profile.racerName]);

  useEffect(() => {
    if (!open || !isSignedIn || !currentUser) return;
    let active = true;
    setLoadingHistory(true);
    setHistoryError(null);
    fetchRaceHistory(currentUser.uid)
      .then((rows) => {
        if (active) setHistory(rows);
      })
      .catch(() => {
        if (active) setHistoryError('Recent race history could not be loaded yet.');
      })
      .finally(() => {
        if (active) setLoadingHistory(false);
      });
    return () => {
      active = false;
    };
  }, [open, isSignedIn, currentUser]);

  if (!open) return null;

  const handleGoogleSignIn = async () => {
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      const cloudProfile = await fetchOrCreateUserProfile(
        cred.user.uid,
        cred.user.displayName || cred.user.email?.split('@')[0] || 'Racer',
      );
      onProfileLoaded(cloudProfile);
      onClose();
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setError('Please enter a valid email address.');
      return;
    }

    if (mode === 'reset') {
      setBusy(true);
      try {
        await sendPasswordResetEmail(auth, trimmedEmail);
        setInfo('Password reset link sent. Check your inbox and spam folder.');
      } catch (err) {
        setError(formatAuthError(err));
      } finally {
        setBusy(false);
      }
      return;
    }

    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }

    if (mode === 'signup') {
      const cleanName = sanitizeRacerName(racerName);
      if (!racerName.trim() || cleanName.length < 1 || cleanName.length > 24) {
        setError('Enter a racer callsign between 1 and 24 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
      setBusy(true);
      try {
        const cred = await createUserWithEmailAndPassword(auth, trimmedEmail, password);
        await updateAuthProfile(cred.user, { displayName: cleanName });
        const cloudProfile = await fetchOrCreateUserProfile(cred.user.uid, cleanName);
        onProfileLoaded(cloudProfile);
        sendEmailVerification(cred.user).catch(() => {
          // non-blocking verification email
        });
        setPassword('');
        setConfirmPassword('');
        setInfo('Account created and synced to the database! Verification email sent.');
      } catch (err) {
        setError(formatAuthError(err));
      } finally {
        setBusy(false);
      }
      return;
    }

    // Sign In
    setBusy(true);
    try {
      const cred = await signInWithEmailAndPassword(auth, trimmedEmail, password);
      const cloudProfile = await fetchOrCreateUserProfile(
        cred.user.uid,
        cred.user.displayName || trimmedEmail.split('@')[0] || 'Racer',
      );
      onProfileLoaded(cloudProfile);
      setPassword('');
      onClose();
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveName = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = sanitizeRacerName(editName);
    setEditName(cleaned);
    onUpdateRacerName(cleaned);
    setSavedNameFlash(true);
    window.setTimeout(() => setSavedNameFlash(false), 1800);
  };

  const handleResendVerification = async () => {
    if (!currentUser) return;
    setBusy(true);
    setError(null);
    try {
      await sendEmailVerification(currentUser);
      setInfo('Verification email sent. Check your inbox.');
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSignOutClick = async () => {
    setBusy(true);
    try {
      await signOut(auth);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const levelInfo = getLevelFromXp(profile.xp);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75"
      onClick={onClose}
    >
      <div
        className="hud-panel border border-amber-400/35 rounded-xl max-w-md w-full overflow-hidden shadow-[0_28px_90px_rgba(0,0,0,0.9)] relative"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top motorsport accent strip */}
        <div
          className="h-1.5 w-full"
          style={{
            background: 'linear-gradient(90deg, #f59e0b 0%, #fde68a 40%, #06b6d4 100%)',
          }}
        />

        {/* Header */}
        <div className="px-6 pt-5 pb-4 border-b border-white/10 flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-amber-500/20 border border-amber-400/40 flex items-center justify-center text-amber-300 shrink-0">
              {isSignedIn ? <ShieldCheck className="w-5 h-5" /> : mode === 'signup' ? <UserPlus className="w-5 h-5" /> : <KeyRound className="w-5 h-5" />}
            </div>
            <div>
              <h2 className="font-display text-2xl font-bold text-white leading-none tracking-wide">
                {isSignedIn ? 'Racer Account' : mode === 'signup' ? 'Create Account' : mode === 'reset' ? 'Reset Password' : 'Sign In'}
              </h2>
              <p className="text-xs text-slate-400 mt-1">
                {isSignedIn
                  ? 'Synced live with cloud garage & leaderboard'
                  : 'Save cars, credits, race history & global rankings'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close account dialog"
            className="p-1.5 rounded text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 max-h-[78vh] overflow-y-auto custom-scroll space-y-4">
          {error && (
            <div className="px-3.5 py-2.5 rounded-lg bg-red-500/15 border border-red-400/40 text-xs text-red-200 leading-relaxed">
              {error}
            </div>
          )}
          {info && (
            <div className="px-3.5 py-2.5 rounded-lg bg-emerald-500/15 border border-emerald-400/40 text-xs text-emerald-200 leading-relaxed flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-300" />
              <span>{info}</span>
            </div>
          )}

          {isSignedIn && currentUser ? (
            <div className="space-y-4">
              {/* Identity card */}
              <div className="rounded-lg bg-black/40 border border-white/10 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[11px] uppercase tracking-wider text-slate-400">Signed in email</div>
                    <div className="text-sm font-medium text-white truncate">{currentUser.email || 'Google Account'}</div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wider shrink-0 ${
                      currentUser.emailVerified
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/35'
                        : 'bg-amber-500/20 text-amber-300 border border-amber-400/35'
                    }`}
                  >
                    {currentUser.emailVerified ? 'Verified' : 'Unverified'}
                  </span>
                </div>

                {!currentUser.emailVerified && currentUser.email && (
                  <button
                    onClick={handleResendVerification}
                    disabled={busy}
                    className="text-xs text-amber-300 hover:text-amber-200 underline cursor-pointer disabled:opacity-50"
                  >
                    Resend verification email
                  </button>
                )}

                <form onSubmit={handleSaveName} className="flex gap-2 pt-1">
                  <input
                    type="text"
                    value={editName}
                    maxLength={24}
                    onChange={(e) => setEditName(e.target.value)}
                    placeholder="Racer callsign"
                    className="flex-1 bg-[#0F151F] border border-white/15 rounded-md px-3 py-1.5 text-sm text-white outline-none focus:border-amber-400"
                  />
                  <button
                    type="submit"
                    className="px-3.5 py-1.5 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold cursor-pointer whitespace-nowrap"
                  >
                    {savedNameFlash ? 'Saved!' : 'Update'}
                  </button>
                </form>
              </div>

              {/* Quick Career Snapshot */}
              {(() => {
                const rank = getTierFromRp(deriveRpFromCareerStats(profile));
                return (
                  <div className="space-y-2.5">
                    <div className="rounded-lg bg-black/40 border border-white/10 px-3.5 py-2.5 space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className={`font-display font-bold uppercase tracking-wider ${rank.tier.textClass}`}>
                          {rank.tier.label} Tier
                        </span>
                        <span className="font-mono-num text-slate-300 font-semibold">
                          {rank.rp} RP{rank.nextTier ? ` / ${rank.nextTier.minRp}` : ' MAX'}
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all"
                          style={{
                            width: `${Math.round(rank.progress * 100)}%`,
                            backgroundColor: rank.tier.color,
                          }}
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-3 gap-2.5 text-center">
                      <div className="rounded-lg bg-white/[0.04] border border-white/10 p-2.5">
                        <div className="text-[10px] uppercase tracking-wider text-slate-400">Level</div>
                        <div className="font-mono-num text-lg font-bold text-white">{levelInfo.level}</div>
                      </div>
                      <div className="rounded-lg bg-white/[0.04] border border-white/10 p-2.5">
                        <div className="text-[10px] uppercase tracking-wider text-slate-400">Wins</div>
                        <div className="font-mono-num text-lg font-bold text-amber-300">{profile.wins}</div>
                      </div>
                      <div className="rounded-lg bg-white/[0.04] border border-white/10 p-2.5">
                        <div className="text-[10px] uppercase tracking-wider text-slate-400">Credits</div>
                        <div className="font-mono-num text-lg font-bold text-emerald-300">
                          {profile.credits.toLocaleString()}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Recent Cloud Race History */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <div className="text-xs font-semibold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                    <Flag className="w-3.5 h-3.5 text-amber-400" />
                    Saved Race History
                  </div>
                  <span className="text-[11px] text-slate-500">{profile.racesPlayed} total</span>
                </div>

                {loadingHistory ? (
                  <div className="text-xs text-slate-400 py-4 text-center">Loading saved races...</div>
                ) : historyError ? (
                  <div className="text-xs text-slate-400 py-3 px-3 rounded bg-white/[0.03] border border-white/10">
                    {historyError}
                  </div>
                ) : history.length === 0 ? (
                  <div className="text-xs text-slate-400 py-4 px-3 rounded bg-white/[0.03] border border-white/10 text-center">
                    Complete a race to log your podiums, times, and rewards here.
                  </div>
                ) : (
                  <div className="space-y-1.5 max-h-44 overflow-y-auto custom-scroll pr-1">
                    {history.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-2 px-3 py-2 rounded bg-black/35 border border-white/[0.08] text-xs"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className={`font-mono-num font-bold w-7 ${
                              item.placement === 1
                                ? 'text-amber-300'
                                : item.placement === 2
                                  ? 'text-slate-200'
                                  : item.placement === 3
                                    ? 'text-orange-300'
                                    : 'text-slate-400'
                            }`}
                          >
                            P{item.placement}
                          </span>
                          <div className="min-w-0">
                            <div className="font-medium text-white truncate">{getMapById(item.mapId).name}</div>
                            <div className="text-[10px] text-slate-400 flex items-center gap-1.5">
                              <Clock className="w-3 h-3" />
                              {formatRaceTime(item.raceTimeMs)} · {item.laps}L
                            </div>
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-mono-num text-emerald-400 font-semibold">
                            +{item.rewardCredits.toLocaleString()} CR
                          </div>
                          <div className="text-[10px] text-amber-300/90 font-mono-num">
                            {item.driftScore.toLocaleString()} drift
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <button
                onClick={handleSignOutClick}
                disabled={busy}
                className="w-full py-2.5 rounded-lg bg-white/[0.08] hover:bg-red-500/20 border border-white/10 hover:border-red-400/40 text-sm font-semibold text-slate-200 hover:text-red-200 flex items-center justify-center gap-2 cursor-pointer transition-colors"
              >
                <LogOut className="w-4 h-4" />
                Sign Out
              </button>
            </div>
          ) : (
            <>
              {/* Mode Switch Tabs */}
              {mode !== 'reset' && (
                <div className="grid grid-cols-2 p-1 rounded-lg bg-black/45 border border-white/10">
                  <button
                    type="button"
                    onClick={() => {
                      setMode('signin');
                      setError(null);
                      setInfo(null);
                    }}
                    className={`py-2 text-xs font-semibold rounded-md cursor-pointer transition-colors ${
                      mode === 'signin'
                        ? 'bg-amber-500 text-slate-950 shadow'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('signup');
                      setError(null);
                      setInfo(null);
                    }}
                    className={`py-2 text-xs font-semibold rounded-md cursor-pointer transition-colors ${
                      mode === 'signup'
                        ? 'bg-amber-500 text-slate-950 shadow'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Create Account
                  </button>
                </div>
              )}

              {/* Email & Password Form */}
              <form onSubmit={handleSubmit} className="space-y-3.5">
                {mode === 'signup' && (
                  <label className="block space-y-1">
                    <span className="text-xs text-slate-300 font-medium">Racer Callsign</span>
                    <div className="relative">
                      <User className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        required
                        maxLength={24}
                        value={racerName}
                        onChange={(e) => setRacerName(e.target.value)}
                        placeholder="ApexLegend"
                        className="w-full bg-[#0F151F] border border-white/15 rounded-lg pl-9 pr-3 py-2 text-sm text-white outline-none focus:border-amber-400"
                      />
                    </div>
                  </label>
                )}

                <label className="block space-y-1">
                  <span className="text-xs text-slate-300 font-medium">Email Address</span>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="racer@apexhorizon.com"
                      autoComplete="email"
                      className="w-full bg-[#0F151F] border border-white/15 rounded-lg pl-9 pr-3 py-2 text-sm text-white outline-none focus:border-amber-400"
                    />
                  </div>
                </label>

                {mode !== 'reset' && (
                  <label className="block space-y-1">
                    <span className="text-xs text-slate-300 font-medium">Password</span>
                    <div className="relative">
                      <KeyRound className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="password"
                        required
                        minLength={6}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="At least 6 characters"
                        autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                        className="w-full bg-[#0F151F] border border-white/15 rounded-lg pl-9 pr-3 py-2 text-sm text-white outline-none focus:border-amber-400"
                      />
                    </div>
                  </label>
                )}

                {mode === 'signup' && (
                  <label className="block space-y-1">
                    <span className="text-xs text-slate-300 font-medium">Confirm Password</span>
                    <div className="relative">
                      <KeyRound className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="password"
                        required
                        minLength={6}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Repeat your password"
                        autoComplete="new-password"
                        className="w-full bg-[#0F151F] border border-white/15 rounded-lg pl-9 pr-3 py-2 text-sm text-white outline-none focus:border-amber-400"
                      />
                    </div>
                  </label>
                )}

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-display text-base font-bold tracking-wide cursor-pointer transition-colors"
                >
                  {busy
                    ? 'Connecting...'
                    : mode === 'signup'
                      ? 'Create Account & Sync Garage'
                      : mode === 'reset'
                        ? 'Send Reset Link'
                        : 'Sign In to Apex Horizon'}
                </button>
              </form>

              <div className="flex items-center justify-between text-xs">
                {mode === 'signin' ? (
                  <button
                    type="button"
                    onClick={() => {
                      setMode('reset');
                      setError(null);
                      setInfo(null);
                    }}
                    className="text-slate-400 hover:text-amber-300 cursor-pointer"
                  >
                    Forgot password?
                  </button>
                ) : mode === 'reset' ? (
                  <button
                    type="button"
                    onClick={() => {
                      setMode('signin');
                      setError(null);
                      setInfo(null);
                    }}
                    className="text-amber-300 hover:text-amber-200 cursor-pointer"
                  >
                    Back to Sign In
                  </button>
                ) : (
                  <span className="text-slate-500 flex items-center gap-1">
                    <Trophy className="w-3 h-3 text-amber-400" />
                    Keeps your guest cars & credits
                  </span>
                )}
              </div>

              <div className="relative py-2">
                <div className="border-t border-white/10" />
                <span className="absolute left-1/2 -translate-x-1/2 top-1/2 -translate-y-1/2 bg-[#090d13] px-2.5 text-[10px] uppercase tracking-widest text-slate-500">
                  or
                </span>
              </div>

              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={busy}
                className="w-full py-2.5 rounded-lg bg-white/[0.07] hover:bg-white/[0.14] border border-white/15 text-sm font-semibold text-white flex items-center justify-center gap-2.5 cursor-pointer transition-colors disabled:opacity-50"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#EA4335"
                    d="M12 10.2v3.9h5.5c-.24 1.27-.96 2.34-2.04 3.06l3.3 2.56c1.92-1.77 3.04-4.38 3.04-7.48 0-.72-.06-1.41-.19-2.04H12z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 22c2.76 0 5.07-.92 6.76-2.48l-3.3-2.56c-.92.62-2.1.98-3.46.98-2.66 0-4.91-1.8-5.72-4.21H2.87v2.64C4.55 19.72 8 22 12 22z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M6.28 13.73A5.99 5.99 0 0 1 5.96 12c0-.6.11-1.18.32-1.73V7.63H2.87A9.99 9.99 0 0 0 2 12c0 1.61.39 3.14 1.07 4.37l3.21-2.64z"
                  />
                  <path
                    fill="#4285F4"
                    d="M12 6.06c1.5 0 2.85.52 3.91 1.53l2.93-2.93C17.06 2.99 14.75 2 12 2 8 2 4.55 4.28 2.87 7.63l3.41 2.64c.81-2.41 3.06-4.21 5.72-4.21z"
                  />
                </svg>
                Continue with Google
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
