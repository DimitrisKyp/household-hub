// The app's guide, read by the AI assistant (tool app_help in lib/services/assistant.ts) to answer
// "how do I…" questions. One entry per topic: what a page shows, how to do things there, and who
// may do them. Button, field and page names are in "quotes", exactly as the English pages show them:
// for other languages the tool adds those labels' translations from the message files.
//
// Keep it in step with the pages: when a page gains or loses something people would ask about,
// change its entry here (tests/unit/app-guide.test.ts checks the quoted labels still exist).
import type { HelpTopic } from "@/lib/assistant-shared";

const CLOSED_MONTHS = `Closed months: a month stays open until the end of the month after it (in December, November and December are open and October is closed). Editors can only add expenses dated in an open month, and not in the future; the owner can add to closed months. Editors can change or delete an expense only if its month is open and they added it themselves, or it was added less than 24 hours ago (by anyone); the owner can change or delete any expense. An expense that can't be changed or deleted shows "Locked".`;

export const APP_GUIDE: Record<HelpTopic, string> = {
  getting_started: `Roles: "Owner", "Editor", "Viewer". The owner created the household and has full control; there is exactly one, and ownership can't be handed over. Editors add and change expenses, budgets, categories, bills, income, goals and reminders, but can't manage members or household settings. Viewers can look at everything and ask the AI assistant, but not change anything. A person belongs to one household only.

Signing up: on the sign-up page ("Create your household") enter "Your name", "Household name", "Email", "Choose a password" (at least 8 characters) and "Repeat password", then "Create account". You become the owner. Confirm your email with the link sent (it works for 24 hours; "Send a new link" if needed); you can't sign in before confirming.
Signing in: "Email" and "Password", then "Sign in". Too many wrong attempts mean waiting a few minutes. "Continue with Google" signs in with Google (when it's turned on); a new Google user then creates a household ("Set up your household": "Household name", "Create household").
Forgot the password: "Forgot password?" on the sign-in page, enter "Email" and "Send reset link". The link works once, for 1 hour. Choose the new password ("New password", "Repeat new password", "Set new password"); this signs you out everywhere.
Joining a household: the owner invites you by email (see members). The invitation link shows the household and your role. New people enter "Your name" and a password and click "Create account and join"; people with an account click "Sign in to accept". Links expire after 7 days and work once. Someone already in a household can't join another.
Navigation: the side menu has "Dashboard", "Finances", "Spending", "Transactions", "Insights", "Goals", "Reminders" and "Members". On phones, the "Menu" button opens it. Your account settings open from your name in the top bar. The "Ask AI" button (bottom right on every page) opens this assistant.

${CLOSED_MONTHS}`,

  dashboard: `The "Dashboard" (the first page) shows this month at a glance: "Monthly income", "Spent this month", "Left this month", "Savings rate", "Fixed bills / month", "Income sources".
Adding an expense (owner and editor): in the "Expense tracker", fill "Description (optional)", "Amount", "Date", "Category" and "Paid by", then "Add expense". The amount must be above zero; the description is up to 120 characters. "Recent this month" lists what was logged. With no categories yet, add one on the "Spending" page first. Viewers see that they have view-only access.
"View budget breakdown & transactions →" opens the "Budget breakdown": this month's spending per category against its limit, and the month's transactions, each with "Delete" (see the rules below). "Search all transactions →" goes to Transactions.
Also on the dashboard: "Goals" (progress; "Manage →" goes to Goals), "Coming up" (reminders due in the next 7 days and overdue ones; "All reminders"), and "Markets & news" (exchange rates for the household's currency and headlines).

${CLOSED_MONTHS}`,

  transactions: `"Transactions" lists all expenses with filters. In "Filters": "Date range" presets ("This month", "Last month", "Last 90 days", "This year", "All time"), "Search" (words in the description), "From"/"To", "Category" (archived ones are marked "… (archived)"), "Paid by". Click "Apply", or "Reset". The filters are in the page's address, so a view can be bookmarked or shared.
"Results" shows "Date", "Description", "Category", "Paid by", "Amount", with the count and total of everything that matches. Click a column heading to sort. 25 per page: "← Newer" / "Older →".
"Edit" on a row opens "Edit expense" to change its description, amount, date, category or who paid, then "Save changes"; "Delete" removes it. Both: owner and editor, under the rules below. Viewers only browse. Expenses are added on the Dashboard, imported from a bank statement, or from a connected bank ("From your bank").
"From your bank" (owner and editor; on "Import a bank statement", above the file import, once a bank is connected on "Finances") lists this month's money gone out of the connected accounts; "Show … from earlier months" adds the older ones. It works like a statement: each payment has a status ("New", "Check" when an expense with the same day and amount is already there), a suggested category and "Paid by"; "Import … expenses" adds the selected ones. Transfers between your own accounts and anything else that isn't spending can be removed from the list with "Dismiss …". Income isn't listed.
"Import a bank statement" (owner and editor) reads the list of transactions exported from e-banking as CSV or Excel (PDF statements can't be read). Choose the "Statement file", then "Read statement". Only money going out is offered. Each row shows a status: "New", "Imported" (imported before, so it isn't added twice), "Check" (same day and amount as an expense added by hand, left unselected) or "Closed month". Categories are suggested from earlier expenses with the same description; the rest start in "Other" (created on import if the household has none). Every row's category can be changed, or set for many at once with "Category for the selected rows" and "Apply". "Dates to import" ("From"/"To") limits the rows shown and imported. Pick "Paid by", then "Import … expenses". If the columns were read wrong, "Wrong columns? Change them": the date, description and amount columns, and the "Charge or credit column" for banks that show amounts without a sign (such as Alpha Bank's «Πρόσημο ποσού» column); then "Read again".

${CLOSED_MONTHS}`,

  budget: `"Finances" (page heading "Income & bank"):
"Income sources": add one with "Description", "Amount", "How often" ("Monthly", "Weekly", "Yearly") and "Whose income", then "Add income"; "Remove" deletes one. Weekly and yearly amounts are shown as a monthly average. "Left after fixed bills" is income minus the fixed bills. Owner and editor change these; viewers only see them.
"Balances" shows the household's connected bank accounts, read only (the app can't move money), with the "Bank balance" in total. They update every morning; "Sync now" (owner and editor) updates them at once.
"Connect a bank" (owner only): click the bank's name, log in at the bank and choose which accounts to share; the bank sends you back to Finances. Only accounts linked in the Enable Banking Control Panel can be read. Access lasts up to 180 days; two weeks before it ends the bank shows "Reconnect by …" and the dashboard asks to reconnect. "Reconnect" (owner) renews it; "Remove" (owner) stops reading the bank, and imported expenses stay.
Viewers see the balances only.
Fixed bills and category limits are on the "Spending" page.`,

  categories: `"Spending" (the categories page) has the categories with their monthly limits, and the fixed bills.
"Categories and monthly limits": add one under "New category" with a name (up to 50 characters, unique) and an optional "Monthly limit", then "Add". Change a limit and "Save"; leave it empty for no limit. "Archive" hides a category (past expenses keep it); archived ones are under "Archived categories (…)" with "Restore". "Delete" only works for a category without expenses; archive the others.
Limits trigger alerts: when a category reaches 80% and 100% of its limit this month, every member gets a notification.
"Fixed bills": add one with "Bill", "Amount", "How often" and "Category", then "Add bill". Choose the category the payment would be logged under, so logging it as an expense too isn't counted twice. Change a bill's category and "Save", or "Remove" it. Reminders for bills are set on the "Reminders" page.
Owner and editor make changes; viewers only see.`,

  insights: `"Insights" shows spending over a "Period" ("Last 6 months", "Last 12 months", "This year"): total spent, "Average per month" (completed months only), "This month so far", "Biggest category"; the charts "Spending per month" (a dashed line shows income), "Left over each month" (red means more went out than came in) and "Spending by category"; "Show as table" shows a chart's numbers as a table. "Savings forecast" is based on the last 3 full months.
"Month in review (AI)": choose a "Month" and click "Show". Owners and editors click "Summarize …" (or "Write it again" when the expenses have changed) to have the AI summarize it and flag anything unusual ("Needs attention", "Keep an eye on", "Worth knowing", with "See these in Transactions"). Everyone reads the summaries. At most 10 are written per household per day.
"Download a report" (owner and editor): an Excel file with the expenses, categories, recurring items, reminders, goals and bank balances. Choose a "Period" ("This month", "Last month", "This year", "Last year", "All time", "Custom range" with "From"/"To") and click "Download Excel". At most 50,000 expenses per file.`,

  goals: `"Goals" are savings targets. "Saved towards open goals" is the total; the "Savings forecast" says whether what's left each month covers what the goals need.
Adding one (owner and editor): "New goal" with "Goal", "Target amount", "Target date (optional)" (in the future), "Note (optional)" and "Already saved (optional)", then "Add goal". Whoever adds it is the goal's owner.
On each goal: progress, a suggested monthly saving, when it will be reached at the recent pace, and "History (…)". "Add money": any owner or editor. "Withdraw": only the goal's owner (if an editor) or the household's owner, and not more than is saved. "Mark completed", "Pause" / "Resume", "Reopen", "Delete" (also deletes its history; can't be undone): owner and editor. When a goal is reached, everyone gets a notification. Viewers only see.`,

  reminders: `"Reminders" has bills to pay and things to do, as a "List" or a "Calendar" (month by month: "Previous month", "Next month", "This month").
"Bills to pay" are the fixed bills from the "Spending" page. "Set a reminder" on one: "Next due date", "Remind me" (on the day, or 1 day to 2 weeks before) and "Who pays", then "Save reminder" ("Remove reminder" removes it). "Mark as paid" moves it to its next due date; tick "Also log it as an expense" to add it as today's expense.
"Things to do": "New reminder" with "What needs doing", "Type", "By" (date), "Remind", "For", "Repeats" ("Doesn't repeat", "Every day", "Every week", "Every month", "Every year") and "Amount (optional)", then "Add task". "Done" completes it (a repeating one moves to its next date); "Undo" brings it back; "Delete" removes it.
Only owners and editors can be chosen under "For" / "Who pays". Changes: owner and editor.
How reminders arrive: a daily check sends an alert in the app (the bell) from the "Remind me" day and on the due date, to the person it's for, or to all owners and editors when it's for anyone. Each person also gets one email with their new reminders (not for ones already read in the app or already paid/done).`,

  members: `"Members" lists everyone in the household with their role, and explains the "Roles".
Only the owner manages members. "Invite someone": "Email address" and "Role" ("Editor" or "Viewer"), then "Send invitation". The link in the email works once, for 7 days; the same address can be invited again after a minute. "Pending invitations" can be resent ("Resend") or cancelled ("Cancel"). Change someone's role in the role list and "Save"; "Remove" takes their access away at once. The owner can't change or remove themselves, and can't make anyone else owner. Editors and viewers can't invite anyone: ask the owner.`,

  account: `The account page opens from your name in the top bar.
"Profile": change "Your name" and "Save name". The email can't be changed yet.
"Language and appearance": "Language" (English or Greek) and "Theme" ("Same as this device", "Dark", "Light"); saved to your account, so they follow you to other devices.
"Household settings" (owner only): "Household name", "Currency", "Timezone", then "Save household settings". Changing the currency doesn't convert amounts. The timezone decides which day and month it is for closed months and reminders.
"Change password": "Current password", "New password" (8 to 128 characters, not a password known from data breaches), "Repeat new password", optionally "Sign out of all other devices", then "Change password".
"Signed-in devices": every device you're signed in on; "Sign out" one, or all the others. Sign out of this device with "Sign out" in the top bar.`,

  notifications: `The bell in the top bar ("Alerts") shows the unread count and opens "Notifications" (the latest 50, unread ones marked "New"). Clicking one marks it read and goes to its page; "Mark all as read" marks them all. Everyone sees only their own.
What sends one: a category reaching 80% and 100% of its monthly limit (to everyone, once per month and level), a goal reached (to everyone), someone joining the household (to the owner) or their role changing (to them), and bills and tasks coming due (see reminders).
While a page is open, short messages also appear when someone else in the household changes something, and the page updates.`,
};

// ── The labels in other languages ────────────────────────────────────────────

type Tree = { [key: string]: string | Tree };

/** Every message as [path, text], e.g. ["dashboard.form.add", "Add expense"]. */
function leaves(tree: Tree, prefix = ""): [string, string][] {
  return Object.entries(tree).flatMap(([key, value]) =>
    typeof value === "string" ? [[`${prefix}${key}`, value] as [string, string]] : leaves(value, `${prefix}${key}.`),
  );
}

/** A message as a pattern: its {placeholders}, and "…" in a label, stand for anything. */
const pattern = (text: string) =>
  new RegExp(
    `^${text
      .split(/\{\w+\}|…/)
      .map(part => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
      .join(".+")}$`,
  );

/** The "quoted" labels in a guide entry. */
export const guideLabels = (text: string) => [...new Set([...text.matchAll(/"([^"]+)"/g)].map(match => match[1]))];

/**
 * Where each English label is in the messages (its path), for finding it in another language;
 * null when no message matches it.
 */
export function labelPath(english: Tree, label: string): string | null {
  const all = leaves(english);
  const exact = all.find(([, text]) => text === label);
  if (exact) return exact[0];
  const loose = all.find(([, text]) => pattern(text).test(label) || pattern(label).test(text));
  return loose?.[0] ?? null;
}

/** The text at a path ("dashboard.form.add") in a language's messages. */
export function messageAt(messages: Tree, path: string): string | null {
  const value = path
    .split(".")
    .reduce<string | Tree | undefined>((node, key) => (typeof node === "object" ? node[key] : undefined), messages);
  return typeof value === "string" ? value : null;
}
