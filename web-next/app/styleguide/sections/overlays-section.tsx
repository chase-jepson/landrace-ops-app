"use client";

import { useState, type ReactElement } from "react";
import { Button } from "@/components/ui/button";
import {
  Modal,
  ModalContent,
  ModalHeader,
  ModalTitle,
  ModalDescription,
  ModalFooter,
} from "@/components/ui/modal";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";

const importSample = `import { Modal, ModalContent, ModalTitle } from "@/components/ui/modal";
import { toast } from "@/components/ui/toast";

<Modal open={open} onOpenChange={setOpen}>
  <ModalContent>…</ModalContent>
</Modal>

toast.success("Saved changes");`;

export default function OverlaysSection(): ReactElement {
  const [modalOpen, setModalOpen] = useState(false);

  return (
    <section
      id="sg-overlays"
      data-testid="section-overlays"
      className="space-y-6 border-b border-border py-8"
    >
      <header className="space-y-1">
        <h2 className="text-xl font-semibold text-text-primary">Overlays</h2>
        <p className="max-w-2xl text-sm text-text-secondary">
          Modal, Popover, Tooltip (Radix) + Tabs + Toast (sonner). All honor
          z-index tokens from globals.css and auto-manage focus trapping.
        </p>
      </header>

      <TooltipProvider>
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="primary" onClick={() => setModalOpen(true)}>
            Open Modal
          </Button>
          <Modal open={modalOpen} onOpenChange={setModalOpen}>
            <ModalContent>
              <ModalHeader>
                <ModalTitle>Example modal</ModalTitle>
                <ModalDescription>
                  Wraps @radix-ui/react-dialog with token-only styling.
                </ModalDescription>
              </ModalHeader>
              <p className="text-sm text-text-secondary">
                Press Esc or click the backdrop to dismiss.
              </p>
              <ModalFooter>
                <Button variant="ghost" onClick={() => setModalOpen(false)}>
                  Cancel
                </Button>
                <Button variant="primary" onClick={() => setModalOpen(false)}>
                  Confirm
                </Button>
              </ModalFooter>
            </ModalContent>
          </Modal>

          <Popover>
            <PopoverTrigger asChild>
              <Button variant="ghost">Open Popover</Button>
            </PopoverTrigger>
            <PopoverContent>
              <p className="text-sm text-text-primary">Popover content.</p>
            </PopoverContent>
          </Popover>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost">Hover for Tooltip</Button>
            </TooltipTrigger>
            <TooltipContent>Tooltip hint</TooltipContent>
          </Tooltip>

          <Button variant="ghost" onClick={() => toast.success("Saved changes")}>
            Fire Toast
          </Button>
        </div>
      </TooltipProvider>

      <Tabs defaultValue="overview">
        <TabsList>
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="details">Details</TabsTrigger>
          <TabsTrigger value="activity">Activity</TabsTrigger>
        </TabsList>
        <TabsContent value="overview">
          <p className="text-sm text-text-secondary">Overview content.</p>
        </TabsContent>
        <TabsContent value="details">
          <p className="text-sm text-text-secondary">Details content.</p>
        </TabsContent>
        <TabsContent value="activity">
          <p className="text-sm text-text-secondary">Activity content.</p>
        </TabsContent>
      </Tabs>

      <pre className="overflow-x-auto rounded-[var(--radius-input)] border border-border bg-surface-1 p-4 font-mono text-xs">
        <code>{importSample}</code>
      </pre>
    </section>
  );
}
