import { describe, it, expect, vi } from "vitest";
import { render } from "@testing-library/react";
import { HostAudio } from "@/components/trivia/HostAudio";

describe("HostAudio", () => {
  it("plays the TTS url when ttsUrl changes", () => {
    const playSpy = vi.fn();
    HTMLMediaElement.prototype.play = playSpy as any;
    const { rerender } = render(<HostAudio ttsUrl={null} musicUrl={null} stingUrl={null} isSpeed={false} />);
    rerender(<HostAudio ttsUrl="https://r2.example.com/ck-0001.mp3" musicUrl={null} stingUrl={null} isSpeed={false} />);
    expect(playSpy).toHaveBeenCalled();
  });

  it("plays the sting on isSpeed transition", () => {
    const playSpy = vi.fn();
    HTMLMediaElement.prototype.play = playSpy as any;
    const { rerender } = render(
      <HostAudio ttsUrl={null} musicUrl={null} stingUrl="https://r2.example.com/sting.mp3" isSpeed={false} />
    );
    rerender(<HostAudio ttsUrl={null} musicUrl={null} stingUrl="https://r2.example.com/sting.mp3" isSpeed={true} />);
    expect(playSpy).toHaveBeenCalled();
  });
});
