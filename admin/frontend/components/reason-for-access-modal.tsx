'use client';

import React, { useState } from 'react'
import { GlassCard } from './glass-card'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { X } from 'lucide-react'

interface ReasonForAccessModalProps {
  isOpen: boolean
  onClose: () => void
  onSubmit: (reason: string) => Promise<void> | void
  evidenceId: string
}

export function ReasonForAccessModal({
  isOpen,
  onClose,
  onSubmit,
  evidenceId,
}: ReasonForAccessModalProps) {
  const [reason, setReason] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)

  const handleSubmit = async () => {
    if (!reason.trim()) return
    setIsSubmitting(true)
    try {
      await onSubmit(reason)
      setReason('')
      onClose()
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="glass border-border/40 bg-card/90 backdrop-blur-xl max-w-md">
        <DialogHeader>
          <DialogTitle className="text-foreground">Request Evidence Access</DialogTitle>
        </DialogHeader>
        
        <div className="space-y-4 py-4">
          <div>
            <p className="text-sm text-muted-foreground mb-2">
              Evidence ID: <span className="font-mono text-xs">{evidenceId}</span>
            </p>
            <p className="text-sm text-muted-foreground">
              Provide a reason for accessing this redacted evidence:
            </p>
          </div>

          <Textarea
            placeholder="e.g., Investigation of potential policy violation, Verification of employee report, etc."
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="bg-card/50 border-border/40 text-foreground placeholder:text-muted-foreground focus:border-primary min-h-24"
          />

          <div className="flex gap-3 justify-end pt-2">
            <Button
              variant="outline"
              onClick={onClose}
              className="border-border/40 text-foreground hover:bg-card/50 bg-transparent"
            >
              Cancel
            </Button>
            <Button
              onClick={handleSubmit}
              disabled={!reason.trim() || isSubmitting}
              className="bg-primary hover:bg-primary/90 text-primary-foreground"
            >
              {isSubmitting ? 'Submitting...' : 'Submit Request'}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
