import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ArrowRight, Pause, Play, SkipForward, Sparkles, Volume2, VolumeX } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { markIntroCompleted } from '../components/ProtectedRoute';

const FRAME_COUNT = 60;
const INTRO_DURATION_MS = 10000;
const FRAME_INTERVAL_MS = 45; // ~22 fps smooth playback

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

  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const framesRef = useRef([]);
  const frameIndexRef = useRef(0);
  const finishedRef = useRef(false);

  const finishIntro = useCallback(() => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    markIntroCompleted();
    if (user) {
      navigate('/dashboard', { replace: true });
    } else {
      navigate('/login', { replace: true });
    }
  }, [user, navigate]);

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

  // Preload all 60 frames into memory for flicker-free canvas animation
  useEffect(() => {
    if (useVideo || hasCustomPhoto) return;
    let cancelled = false;
    const loaded = new Array(FRAME_COUNT);

    for (let i = 1; i <= FRAME_COUNT; i++) {
      const img = new Image();
      const padded = String(i).padStart(2, '0');
      img.src = `/assets/welcome-frames/frame-${padded}.jpg`;
      img.onload = () => {
        if (!cancelled) loaded[i - 1] = img;
      };
    }
    framesRef.current = loaded;

    return () => {
      cancelled = true;
    };
  }, [useVideo, hasCustomPhoto]);

  // Draw preloaded frames smoothly onto canvas + advance intro progress
  useEffect(() => {
    if (useVideo || !isPlaying) return;

    let rafId = null;
    let lastFrameTime = performance.now();
    let lastTickTime = performance.now();

    const drawCover = (ctx, img, w, h) => {
      const scale = Math.max(w / img.width, h / img.height);
      const dw = img.width * scale;
      const dh = img.height * scale;
      const dx = (w - dw) / 2;
      const dy = (h - dh) / 2;
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(img, dx, dy, dw, dh);
    };

    const loop = (now) => {
      const deltaProgress = ((now - lastTickTime) / INTRO_DURATION_MS) * 100;
      lastTickTime = now;

      setProgress((prev) => {
        const next = prev + deltaProgress;
        if (next >= 100) {
          setTimeout(finishIntro, 200);
          return 100;
        }
        return next;
      });

      if (!hasCustomPhoto && now - lastFrameTime >= FRAME_INTERVAL_MS) {
        lastFrameTime = now;
        const canvas = canvasRef.current;
        const ctx = canvas?.getContext ? canvas.getContext('2d') : null;
        if (canvas && ctx) {
          const w = window.innerWidth || 1280;
          const h = window.innerHeight || 720;
          if (canvas.width !== w || canvas.height !== h) {
            canvas.width = w;
            canvas.height = h;
          }
          const imgs = framesRef.current;
          const nextIdx = (frameIndexRef.current + 1) % FRAME_COUNT;
          frameIndexRef.current = nextIdx;
          const img = imgs[nextIdx] || imgs.find(Boolean);
          if (img && img.complete && img.naturalWidth > 0) {
            drawCover(ctx, img, w, h);
          }
        }
      }

      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [useVideo, hasCustomPhoto, isPlaying, finishIntro]);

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
      {/* Cinematic Video, Custom Photo, or Preloaded Canvas Sequence Background */}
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
          <canvas
            ref={canvasRef}
            aria-label="Luffy AI Cinematic Sequence"
            className={`w-full h-full object-cover opacity-60 filter saturate-90 contrast-110 ${
              isPlaying ? 'ken-burns-cinematic' : ''
            }`}
          />
        )}

        {/* Obsidian & Gold Cinematic Vignette + Lighting */}
        <div className="absolute inset-0 bg-gradient-to-b from-background/85 via-background/40 to-background" />
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(212,175,55,0.2)_0%,transparent_65%)]" />

        {/* AI-Inspired Gold & White Particles */}
        <div className="gold-particle absolute top-1/4 left-1/4 w-2 h-2 rounded-full bg-primary opacity-65 blur-[0.5px]" />
        <div className="gold-particle-delay absolute top-1/3 right-1/4 w-3 h-3 rounded-full bg-secondary opacity-45 blur-[1px]" />
        <div className="gold-particle-slow absolute bottom-1/3 left-1/3 w-1.5 h-1.5 rounded-full bg-on-background opacity-55" />
        <div className="gold-particle absolute bottom-1/4 right-1/3 w-2.5 h-2.5 rounded-full bg-primary opacity-50" />
        <div className="gold-particle-delay absolute top-1/2 left-1/5 w-2 h-2 rounded-full bg-secondary opacity-40" />
      </div>

      {/* Top Controls Bar */}
      <motion.header
        initial={{ opacity: 0, y: -12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5 }}
        className="relative z-10 flex items-center justify-between px-gutter-md md:px-gutter-xl py-5"
      >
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
      </motion.header>

      {/* Center Cinematic Brand Experience */}
      <main className="relative z-10 flex-1 flex flex-col items-center justify-center text-center px-gutter-md py-8">
        <div className="max-w-2xl flex flex-col items-center gap-gutter-md">
          <motion.div
            initial={{ opacity: 0, scale: 0.75 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.75, ease: [0.2, 0, 0, 1] }}
            className="relative"
          >
            <motion.div
              animate={{ rotate: 360 }}
              transition={{ duration: 18, repeat: Infinity, ease: 'linear' }}
              className="absolute -inset-3 rounded-2xl border border-primary/40 border-dashed"
            />
            <div className="absolute -inset-4 rounded-2xl bg-gradient-to-r from-primary/35 to-secondary/25 blur-xl opacity-80" />
            <img
              src="/assets/luffy-logo.jpg"
              alt="Luffy AI Official Logo"
              className="relative w-20 h-20 md:w-24 md:h-24 rounded-xl object-cover bg-on-background border-2 border-primary/70 shadow-2xl"
            />
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.15 }}
            className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-surface/80 backdrop-blur-md border border-primary/30"
          >
            <Sparkles className="w-3.5 h-3.5 text-primary" />
            <span className="font-label text-label-sm text-secondary tracking-widest uppercase">
              LUFFY AI · NEXT-GEN INTELLIGENCE
            </span>
          </motion.div>

          <motion.h1
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.65, delay: 0.25 }}
            className="font-display text-display-lg-mobile md:text-display-lg text-on-surface tracking-tight"
          >
            Welcome to Luffy AI
          </motion.h1>

          <motion.p
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.65, delay: 0.35 }}
            className="text-body-lg md:text-title-lg text-on-surface-variant font-normal"
          >
            Your Intelligence. Your Creativity. Your AI.
          </motion.p>

          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.65, delay: 0.45 }}
            className="flex flex-wrap items-center justify-center gap-gutter-md mt-3"
          >
            <button
              type="button"
              onClick={finishIntro}
              className="inline-flex items-center gap-2 px-7 py-3.5 rounded-md bg-gradient-to-r from-primary to-secondary text-on-primary font-label text-label-lg shadow-xl hover:opacity-95 active:scale-95 transition-transform"
            >
              <span>Enter Luffy AI</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </motion.div>
        </div>
      </main>

      {/* Subtle Loading & Progress Footer */}
      <footer className="relative z-10 px-gutter-md md:px-gutter-xl pb-6 flex flex-col items-center gap-3">
        <div className="w-full max-w-md h-1.5 rounded-full bg-surface-container-highest overflow-hidden border border-outline-variant/50">
          <div
            className="h-full bg-gradient-to-r from-primary to-secondary transition-all duration-100"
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
