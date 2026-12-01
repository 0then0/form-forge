"use client";

import { Button } from "@form-forge/ui";

export const PrintSubmissionButton = () => (
  <Button size="sm" variant="secondary" onClick={() => window.print()}>
    Print / Save as PDF
  </Button>
);
