import { useEffect, useRef, useState, useCallback } from "react";

export function useBackgroundAudio(src) {
  const audioRef = useRef(null);
  const [playing, setPlaying] = useState(true); // default ON

  useEffect(() => {
    const audio = new Audio(src);
    audio.loop = true;
    audio.volume = 0.5;
    audio.muted = true; // 👈 start muted so autoplay can succeed
    audioRef.current = audio;

    // Try muted autoplay
    audio.play().catch(() => {
      console.log("Autoplay blocked. Waiting for user interaction...");
    });

    return () => {
      audio.pause();
      audioRef.current = null;
    };
  }, [src]);

  const ensurePlay = useCallback(() => {
    if (!audioRef.current) return;
    audioRef.current.muted = false; // 👈 unmute
    audioRef.current.play().catch(() => {});
    setPlaying(true);
  }, []);

  const toggle = useCallback(() => {
    if (!audioRef.current) return;
    if (playing) {
      audioRef.current.pause();
    } else {
      audioRef.current.muted = false;
      audioRef.current.play().catch(() => {});
    }
    setPlaying(!playing);
  }, [playing]);

  // Auto-pause on tab hidden/minimized; resume if user had it enabled
  useEffect(() => {
    const pause = () => {
      const a = audioRef.current;
      if (!a) return;
      a.pause();
    };

    const maybeResume = () => {
      const a = audioRef.current;
      if (!a) return;
      if (!document.hidden && playing) {
        a.muted = false;
        a.play().catch(() => {});
      }
    };

    const onVisibility = () => {
      if (document.hidden) pause();
      else maybeResume();
    };

    document.addEventListener("visibilitychange", onVisibility);
    // Handle bfcache/tab restore and iOS page lifecycle
    window.addEventListener("pageshow", maybeResume);
    window.addEventListener("pagehide", pause);

    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pageshow", maybeResume);
      window.removeEventListener("pagehide", pause);
    };
  }, [playing]);

  return { playing, toggle, ensurePlay };
}
