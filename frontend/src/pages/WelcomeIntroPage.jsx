import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ArrowRight, Pause, Play, SkipForward, Sparkles, Volume2, VolumeX } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { markIntroCompleted } from '../components/ProtectedRoute';

const FRAME_COUNT = 60;
const INTRO_DURATION_MS = 10000;

export default function WelcomeIntroPage() {
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const isReplay = searchParams.get('replay') === '1';

  const videoUrl = import.meta.env.VITE_WELCOME_VIDEO_URL || '/assets/welcome-intro.mp4';
  const customPhotoUrl = import.meta.env.VITE_WELCOME_PHOTO_URL || '/assets/welcome-photo.jpg';

  const [useVideo, setUseVideo] = useState(false);
  const [hasCustomPhoto, setHasCustomPhoto] = useState(false);
  const [isPlaying, setIsPlaying] = useState(true);
  const [isMuted, setIsMuted] = useState(true);
  const [progress, setProgress] = useState(0);
  const [frameIdx, setFrameIdx] = useState(1);

  const videoRef = useRef(null);

  const frameSrc = useMemo(() => {
    const padded = String(frameIdx).padStart(2, '0');
    return `/assets/welcome-frames/frame-${padded}.jpg`;
  }, [frameIdx]);

  // Skip intro & login automatically if already authenticated (unless ?replay=1)
  useEffect(() => {
    if (!loading && user && !isReplay) {
      markIntroCompleted();
      navigate('/dashboard', { replace: true });
    }
  }, [user, loading, isReplay, navigate]);

  // Probe whether an actual MP4 video asset is available at videoUrl
  useEffect(() => {
    if (!videoUrl) return;
    let cancelled = false;
    fetch(videoUrl, { method: 'HEAD' })
      .then((res) => {
        if (cancelled) return;
        const ct = res.headers.get('content-type') || '';
        if (res.ok && ct.startsWith('video/')) {
          setUseVideo(true);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [videoUrl]);

  // Probe whether user placed a custom reference photo at /assets/welcome-photo.jpg
  useEffect(() => {
    if (!customPhotoUrl) return;
    const img = new Image();
    img.onload = () => setHasCustomPhoto(true);
    img.onerror = () => setHasCustomPhoto(false);
    img.src = customPhotoUrl;
  }, [customPhotoUrl]);

  const finishIntro = () => {
    markIntroCompleted();
    if (user) {
      navigate('/dashboard', { replace: true });
    } else {
      navigate('/login', { replace: true });
    }
  };

  // Fallback cinematic frame sequence + progress timer when MP4 video is not configured
  useEffect(() => {
    if (useVideo || !isPlaying) return;

    const tickMs = 90;
    const stepPct = (tickMs / INTRO_DURATION_MS) * 100;

    const timer = setInterval(() => {
      setFrameIdx((prev) => (prev >= FRAME_COUNT ? 1 : prev + 1));
      setProgress((prev) => {
        const next = prev + stepPct;
        if (next >= 100) {
          clearInterval(timer);
          setTimeout(finishIntro, 250);
          return 100;
        }
        return next;
      });
    }, tickMs);

    return () => clearInterval(timer);
  }, [useVideo, isPlaying]);

  const togglePlayPause = () => {
    if (useVideo && videoRef.current) {
      if (videoRef.current.paused) {
        videoRef.current.play().catch(() => {});
        setIsPlaying(true);
      } else {
        videoRef.current.pause();
        setIsPlaying(false);
      }
    } else {
      setIsPlaying((prev) => !prev);
    }
  };

  const toggleMute = () => {
    if (videoRef.current) {
      videoRef.current.muted = !isMuted;
    }
    setIsMuted((prev) => !prev);
  };

  return (
    <div className="min-h-screen bg-background text-on-background relative overflow-hidden flex flex-col justify-between">
      {/* Cinematic Video or Photo/Frame-Sequence Background */}
      <div className="fixed inset-0 z-0">
        {useVideo ? (
          <video
            ref={videoRef}
            src={videoUrl}
            autoPlay
            muted={isMuted}
            playsInline
            onEnded={finishIntro}
            onTimeUpdate={(e) => {
              const v = e.currentTarget;
              if (v.duration > 0) setProgress((v.currentTime / v.duration) * 100);
            }}
            onError={() => setUseVideo(false)}
            className="w-full h-full object-cover opacity-65"
          />
        ) : hasCustomPhoto ? (
          <img
            src={customPhotoUrl}
            alt="Luffy AI Cinematic Reference"
            className={`w-full h-full object-cover opacity-55 ${isPlaying ? 'ken-burns-cinematic' : ''}`}
          />
        ) : (
          <img
            src={frameSrc}
            alt="Luffy AI Cinematic Sequence"
            className={`w-full h-full object-cover opacity-55 filter saturate-75 contrast-110 ${
              isPlaying ? 'ken-burns-cinematic' : ''
            }`}
          />
        )}

        {/* Obsidian & Gold Cinematic Vignette + Lighting */}
        <div className="absolute inset-0 bg-gradient-to-b from-background/85 via-background/45 to-background" />
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(212,175,55,0.16)_0%,transparent_65%)]" />

        {/* AI-Inspired Gold & White Particles */}
        <div className="gold-particle absolute top-1/5 left-1/4 w-2 h-2 rounded-full bg-primary opacity-60 blur-[0.5px]" />
        <div className="gold-particle-delay absolute top-1/3 right-1/4 w-3 h-3 rounded-full bg-secondary opacity-40 blur-[1px]" />
        <div className="gold-particle-slow absolute bottom-1/3 left-1/3 w-1.5 h-1.5 rounded-full bg-on-background opacity-50" />
        <div className="gold-particle absolute bottom-1/4 right-1/3 w-2.5 h-2.5 rounded-full bg-primary opacity-45" />
      </div>

      {/* Top Controls Bar */}
      <header className="relative z-10 flex items-center justify-between px-gutter-md md:px-gutter-xl py-5">
        <div className="flex items-center gap-gutter-sm">
          <img
            src="/assets/luffy-logo.jpg"
            alt="Luffy AI Logo"
            className="w-10 h-10 rounded-lg object-cover bg-on-background border border-primary/40 shadow-lg"
          />
          <span className="font-headline text-headline-sm text-on-surface tracking-wider">LUFFY AI</span>
        </div>

        <div className="flex items-center gap-gutter-sm">
          <button
            type="button"
            onClick={togglePlayPause}
            aria-label={isPlaying ? 'Pause intro' : 'Play intro'}
            className="w-10 h-10 rounded-full bg-surface/80 backdrop-blur-md border border-outline-variant text-on-surface hover:border-primary hover:text-primary flex items-center justify-center transition-colors"
          >
            {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
          </button>

          {useVideo && (
            <button
              type="button"
              onClick={toggleMute}
              aria-label={isMuted ? 'Unmute intro' : 'Mute intro'}
              className="w-10 h-10 rounded-full bg-surface/80 backdrop-blur-md border border-outline-variant text-on-surface hover:border-primary hover:text-primary flex items-center justify-center transition-colors"
            >
              {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
          )}

          <button
            type="button"
            onClick={finishIntro}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-surface/85 backdrop-blur-md border border-outline-variant text-label-md text-on-surface hover:border-primary hover:text-primary transition-colors"
          >
            <span>Skip Intro</span>
            <SkipForward className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Center Cinematic Brand Experience */}
      <main className="relative z-10 flex-1 flex flex-col items-center justify-center text-center px-gutter-md py-8">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.7, ease: [0.2, 0, 0, 1] }}
          className="max-w-2xl flex flex-col items-center gap-gutter-md"
        >
          <div className="relative">
            <div className="absolute -inset-3 rounded-2xl bg-gradient-to-r from-primary/30 to-secondary/20 blur-xl opacity-75" />
            <img
              src="/assets/luffy-logo.jpg"
              alt="Luffy AI Official Logo"
              className="relative w-20 h-20 md:w-24 md:h-24 rounded-xl object-cover bg-on-background border-2 border-primary/60 shadow-2xl"
            />
          </div>

          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-surface/80 backdrop-blur-md border border-primary/30">
            <Sparkles className="w-3.5 h-3.5 text-primary" />
            <span className="font-label text-label-sm text-secondary tracking-widest uppercase">
              LUFFY AI · NEXT-GEN INTELLIGENCE
            </span>
          </div>

          <h1 className="font-display text-display-lg-mobile md:text-display-lg text-on-surface tracking-tight">
            Welcome to Luffy AI
          </h1>

          <p className="text-body-lg md:text-title-lg text-on-surface-variant font-normal">
            Your Intelligence. Your Creativity. Your AI.
          </p>

          <div className="flex flex-wrap items-center justify-center gap-gutter-md mt-3">
            <button
              type="button"
              onClick={finishIntro}
              className="inline-flex items-center gap-2 px-7 py-3.5 rounded-md bg-gradient-to-r from-primary to-secondary text-on-primary font-label text-label-lg shadow-xl hover:opacity-95 active:scale-95 transition-transform"
            >
              <span>Enter Luffy AI</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </motion.div>
      </main>

      {/* Subtle Loading & Progress Footer */}
      <footer className="relative z-10 px-gutter-md md:px-gutter-xl pb-6 flex flex-col items-center gap-3">
        <div className="w-full max-w-md h-1.5 rounded-full bg-surface-container-highest overflow-hidden border border-outline-variant/50">
          <div
            className="h-full bg-gradient-to-r from-primary to-secondary transition-all duration-150"
            style={{ width: `${Math.min(100, Math.max(0, progress))}%` }}
          />
        </div>
        <div className="flex items-center gap-2 text-label-sm text-on-surface-variant">
          <span className="w-2 h-2 rounded-full bg-primary animate-pulse" />
          <span>
            {useVideo
              ? 'Playing welcome video · Auto-continuing when finished'
              : hasCustomPhoto
              ? 'Cinematic photo intro mode · Configurable MP4 ready'
              : 'Cinematic animated sequence · Configurable MP4 & photo ready'}
          </span>
        </div>
      </footer>
    </div>
  );
}
