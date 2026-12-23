import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { SectionVideoPlayer } from "@/components/operations-academy/reader/section-video-player";

describe("SectionVideoPlayer", () => {
  it("renders a video element with the provided src and poster", () => {
    const { container } = render(
      <SectionVideoPlayer
        videoUrl="https://r2.example/v.mp4"
        captionsUrl="https://r2.example/c.vtt"
        posterUrl="https://r2.example/p.png"
        onEnded={() => {}}
      />
    );
    const video = container.querySelector("video");
    expect(video).toBeTruthy();
    expect(video?.getAttribute("src")).toBe("https://r2.example/v.mp4");
    expect(video?.getAttribute("poster")).toBe("https://r2.example/p.png");
  });

  it("does not show native controls", () => {
    const { container } = render(
      <SectionVideoPlayer
        videoUrl="x" captionsUrl="y" posterUrl="z" onEnded={() => {}}
      />
    );
    const video = container.querySelector("video") as HTMLVideoElement;
    expect(video.controls).toBe(false);
  });

  it("calls onEnded when the video ends", () => {
    const onEnded = vi.fn();
    const { container } = render(
      <SectionVideoPlayer
        videoUrl="x" captionsUrl="y" posterUrl="z" onEnded={onEnded}
      />
    );
    const video = container.querySelector("video") as HTMLVideoElement;
    fireEvent.ended(video);
    expect(onEnded).toHaveBeenCalledTimes(1);
  });

  it("snaps back when currentTime jumps forward more than 1.5s", () => {
    const { container } = render(
      <SectionVideoPlayer
        videoUrl="x" captionsUrl="y" posterUrl="z" onEnded={() => {}}
      />
    );
    const video = container.querySelector("video") as HTMLVideoElement;
    let internal = 0;
    const setSpy = vi.fn((v: number) => {
      internal = v;
    });
    Object.defineProperty(video, "currentTime", {
      configurable: true,
      get: () => internal,
      set: setSpy
    });
    // Walk forward in small (sub-tolerance) steps so the player updates
    // its lastValidTimeRef. Then simulate a forward scrub to verify it
    // snaps back to the last valid time, not zero.
    internal = 1;
    fireEvent.timeUpdate(video);
    internal = 2;
    fireEvent.timeUpdate(video);
    internal = 3;
    fireEvent.timeUpdate(video);
    setSpy.mockClear();
    // Now simulate a scrub forward
    internal = 30;
    fireEvent.timeUpdate(video);
    // Player should have written the last valid time (3) back
    expect(setSpy).toHaveBeenCalledWith(3);
  });

  it("renders Play buttons when paused (center overlay + footer)", () => {
    render(
      <SectionVideoPlayer
        videoUrl="x" captionsUrl="y" posterUrl="z" onEnded={() => {}}
      />
    );
    // Two Play buttons exist while paused: the center overlay (visible by
    // default for discoverability, especially in landscape where the
    // footer sits below the fold) and the persistent footer control.
    // Both wire to the same togglePlay handler.
    const buttons = screen.getAllByRole("button", { name: /^play$/i });
    expect(buttons.length).toBe(2);
  });
});
