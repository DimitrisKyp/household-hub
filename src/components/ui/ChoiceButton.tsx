"use client";

// One of several submit buttons that send the same form (a goal's Add money / Withdraw, a bill's
// Save / Remove reminder) or share one action. All of them are disabled while any is busy (`busy`),
// but only the one that was clicked shows it.
import { useFormStatus } from "react-dom";
import Button, { type ButtonProps } from "@/components/ui/Button";

type ChoiceButtonProps = ButtonProps & {
  /** name and value tell the buttons apart: the clicked one's are sent with the form. */
  name: string;
  value: string;
  /** Anything this form (or its siblings) is doing: disables the button without showing it as busy. */
  busy: boolean;
};

export default function ChoiceButton({ busy, ...props }: ChoiceButtonProps) {
  // The status of the <form> this button is in. `data` is what was sent, clicked button included.
  const { pending, data } = useFormStatus();
  return <Button type="submit" disabled={busy} pending={pending && data?.get(props.name) === props.value} {...props} />;
}
