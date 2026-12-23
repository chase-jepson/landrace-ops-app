import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "../../components/ui/tabs";

describe("Tabs primitive", () => {
  it("renders only active tab content", () => {
    render(
      <Tabs value="a">
        <TabsList>
          <TabsTrigger value="a">A</TabsTrigger>
          <TabsTrigger value="b">B</TabsTrigger>
        </TabsList>
        <TabsContent value="a">A-panel</TabsContent>
        <TabsContent value="b">B-panel</TabsContent>
      </Tabs>
    );
    expect(screen.getByText("A-panel")).toBeDefined();
    expect(screen.queryByText("B-panel")).toBeNull();
  });

  it("active trigger has data-[state=active]:text-mint + border-mint utilities", () => {
    render(
      <Tabs value="a">
        <TabsList>
          <TabsTrigger value="a" data-testid="trig-a">A</TabsTrigger>
          <TabsTrigger value="b" data-testid="trig-b">B</TabsTrigger>
        </TabsList>
      </Tabs>
    );
    const a = screen.getByTestId("trig-a");
    expect(a.className).toContain("data-[state=active]:border-mint");
    expect(a.className).toContain("data-[state=active]:text-mint");
  });

  it("inactive trigger has border-transparent + text-text-secondary", () => {
    render(
      <Tabs value="a">
        <TabsList>
          <TabsTrigger value="a">A</TabsTrigger>
          <TabsTrigger value="b" data-testid="trig-b">B</TabsTrigger>
        </TabsList>
      </Tabs>
    );
    const b = screen.getByTestId("trig-b");
    expect(b.className).toContain("border-transparent");
    expect(b.className).toContain("text-text-secondary");
  });
});
