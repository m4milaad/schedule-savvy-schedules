import { useEffect, useState } from "react"

import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { buttonVariants } from "@/components/ui/button"

interface Question { title: string; description: string; action: string }
type Asked = Question & { answer: (yes: boolean) => void }

let show: ((asked: Asked) => void) | null = null

/** Ask before something that can't be undone. Resolves to true only when the person agrees. */
export const askConfirm = (question: Question) =>
  new Promise<boolean>(answer => (show ? show({ ...question, answer }) : answer(false)))

/** Mounted once in App; draws the question askConfirm() is waiting on. */
export function ConfirmHost() {
  const [asked, setAsked] = useState<Asked | null>(null)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    show = next => { setAsked(next); setOpen(true) }
    return () => { show = null }
  }, [])
  const close = (yes: boolean) => { asked?.answer(yes); setOpen(false) }

  return (
    <AlertDialog open={open} onOpenChange={next => !next && close(false)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{asked?.title}</AlertDialogTitle>
          <AlertDialogDescription>{asked?.description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction className={buttonVariants({ variant: "destructive" })} onClick={() => close(true)}>
            {asked?.action}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
