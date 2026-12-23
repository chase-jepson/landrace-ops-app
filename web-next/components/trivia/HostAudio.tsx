"use client";

import { useEffect, useRef } from "react";

type Props = {
  ttsUrl: string | null;
  musicUrl: string | null;
  stingUrl: string | null;
  isSpeed: boolean;
  ttsVolume?: number;
  musicVolume?: number;
  stingVolume?: number;
};

export function HostAudio({
  ttsUrl,
  musicUrl,
  stingUrl,
  isSpeed,
  ttsVolume = 1,
  musicVolume = 0.5,
  stingVolume = 0.8,
}: Props) {
  const ttsRef = useRef<HTMLAudioElement>(null);
  const musicRef = useRef<HTMLAudioElement>(null);
  const stingRef = useRef<HTMLAudioElement>(null);

  useEffect(() => {
    if (ttsUrl && ttsRef.current) {
      ttsRef.current.volume = ttsVolume;
      void ttsRef.current.play();
    }
  }, [ttsUrl, ttsVolume]);

  useEffect(() => {
    if (musicUrl && musicRef.current) {
      musicRef.current.volume = musicVolume;
      void musicRef.current.play();
    }
  }, [musicUrl, musicVolume]);

  useEffect(() => {
    if (isSpeed && stingUrl && stingRef.current) {
      stingRef.current.volume = stingVolume;
      void stingRef.current.play();
    }
  }, [isSpeed, stingUrl, stingVolume]);

  return (
    <>
      {ttsUrl && <audio ref={ttsRef} src={ttsUrl} />}
      {musicUrl && <audio ref={musicRef} src={musicUrl} loop />}
      {stingUrl && <audio ref={stingRef} src={stingUrl} />}
    </>
  );
}
