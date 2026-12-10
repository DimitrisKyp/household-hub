"use client";

import { useActionState } from "react";
import Button from "@/components/ui/Button";
import { changeMemberRoleAction, removeMemberAction } from "@/lib/actions/members";
import type { FormState } from "@/lib/forms";
import type { listMembers } from "@/lib/services/members";
import { useTranslations } from "@/i18n/client";
import { useConfirmSubmit } from "@/components/ui/ConfirmProvider";

/** A member as the members page passes it: a row from listMembers, with the join date as a label. */
export type MemberListItem = Omit<Awaited<ReturnType<typeof listMembers>>[number], "joinedAt"> & { joinedLabel: string };

const selectClass =
  "rounded-lg border border-white/10 bg-slate-950/60 px-2 py-1.5 text-xs text-white outline-none focus:border-cyan-400 disabled:opacity-60";

function Message({ state }: { state: FormState }) {
  if (state.error)
    return (
      <p role="alert" className="mt-2 text-xs text-rose-300">
        {state.error}
      </p>
    );
  if (state.success)
    return (
      <p role="status" className="mt-2 text-xs text-emerald-300">
        {state.success}
      </p>
    );
  return null;
}

// Removing is handled by the list, not the row: the row disappears once it works, and the
// result ("Sam was removed from the household.") has to stay on screen.
type MemberRowProps = {
  member: MemberListItem;
  canManage: boolean;
  isYou: boolean;
  removeAction: (formData: FormData) => void;
  removePending: boolean;
};

function MemberRow({ member, canManage, isYou, removeAction, removePending }: MemberRowProps) {
  const confirmSubmit = useConfirmSubmit();
  const [roleState, roleAction, rolePending] = useActionState(changeMemberRoleAction, {});
  const editable = canManage && member.role !== "owner";
  const t = useTranslations("members");
  const common = useTranslations("common");

  return (
    <li className="rounded-xl border border-white/5 bg-white/5 px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate font-medium text-white">
            {member.name}
            {isYou ? <span className="ml-2 text-xs font-normal text-slate-400">{t("list.you")}</span> : null}
          </p>
          <p className="truncate text-sm text-slate-400">{member.email}</p>
          <p className="text-xs text-slate-500">{t("list.joined", { date: member.joinedLabel })}</p>
        </div>

        {editable ? (
          <div className="flex items-center gap-2">
            {/* A Save button rather than saving on change: a plain form submit also works before the
                page's JavaScript has loaded, so a quick change can't get lost. */}
            <form action={roleAction} className="flex items-center gap-2">
              <input type="hidden" name="memberId" value={member.memberId} />
              <label className="sr-only" htmlFor={`role-${member.memberId}`}>
                {t("list.roleFor", { name: member.name })}
              </label>
              <select id={`role-${member.memberId}`} name="role" defaultValue={member.role} className={selectClass}>
                <option value="editor">{common("roles.editor")}</option>
                <option value="viewer">{common("roles.viewer")}</option>
              </select>
              <Button
                type="submit"
                pending={rolePending}
                aria-label={t("list.saveRoleFor", { name: member.name })}
                variant="secondary"
                size="xs"
              >
                {t("list.save")}
              </Button>
            </form>
            <form
              action={removeAction}
              onSubmit={confirmSubmit({ title: t("list.confirmRemove", { name: member.name }), confirmLabel: t("list.remove") })}
            >
              <input type="hidden" name="memberId" value={member.memberId} />
              <Button
                type="submit"
                pending={removePending}
                variant="secondary"
                size="xs"
                className="hover:border-rose-400/50 hover:text-rose-200"
              >
                {t("list.remove")}
              </Button>
            </form>
          </div>
        ) : (
          <span className="rounded-full bg-white/10 px-3 py-1 text-xs font-medium text-slate-200">{common(`roles.${member.role}`)}</span>
        )}
      </div>
      <Message state={roleState} />
    </li>
  );
}

type MemberListProps = {
  members: MemberListItem[];
  canManage: boolean;
  currentUserId: string;
};

export default function MemberList({ members, canManage, currentUserId }: MemberListProps) {
  const [removeState, removeAction, removePending] = useActionState(removeMemberAction, {});

  return (
    <div>
      <div className="[&>p]:mt-0 [&>p]:mb-3">
        <Message state={removeState} />
      </div>
      <ul className="space-y-3">
        {members.map(member => (
          <MemberRow
            key={member.memberId}
            member={member}
            canManage={canManage}
            isYou={member.userId === currentUserId}
            removeAction={removeAction}
            removePending={removePending}
          />
        ))}
      </ul>
    </div>
  );
}
