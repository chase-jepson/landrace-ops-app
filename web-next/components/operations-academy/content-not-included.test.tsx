import { render, screen } from "@testing-library/react";
import { ContentNotIncluded } from "./content-not-included";

describe("ContentNotIncluded", () => {
  it("says that course content is not included", () => {
    render(<ContentNotIncluded what="Course content" />);
    expect(
      screen.getByText("Course content is not included in this repository.")
    ).toBeInTheDocument();
  });
});
