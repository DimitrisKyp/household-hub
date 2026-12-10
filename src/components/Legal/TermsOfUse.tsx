// The terms of use (/terms), in English and Greek. Keep both versions saying the same thing, and
// change LEGAL_UPDATED (LegalDocument.tsx) with every edit.
import Link from "next/link";
import type { Locale } from "@/i18n/config";
import { ContactEmail, List, OPERATOR, P, Section } from "./LegalDocument";

export default function TermsOfUse({ locale }: { locale: Locale }) {
  return locale === "el" ? <TermsEl /> : <TermsEn />;
}

const linkClass = "text-cyan-300 hover:underline";

function TermsEn() {
  return (
    <>
      <P>
        These terms are an agreement between you and {OPERATOR.name}, who runs Household Hub ({OPERATOR.site}). By creating an account or
        using the app, you accept them. How we handle your data is described in the{" "}
        <Link href="/privacy" className={linkClass}>
          privacy policy
        </Link>
        .
      </P>

      <Section title="1. Your account">
        <List>
          <li>You must be at least 18 years old.</li>
          <li>Give a real email address and keep your password to yourself. You are responsible for what is done with your account.</li>
          <li>
            Each account is for one person. Tell us at <ContactEmail /> if you think someone else has used yours.
          </li>
        </List>
      </Section>

      <Section title="2. Households and roles">
        <P>
          The person who creates a household is its owner. The owner can invite others and choose their role (owner, editor or viewer);
          everyone in a household sees its data, as far as their role allows. Only invite people you want to share your household&apos;s
          finances with. The owner can remove members at any time.
        </P>
      </Section>

      <Section title="3. Your data">
        <P>
          What you enter stays yours. You allow us to store and process it only to run the app for you and your household. You are
          responsible for having the right to enter what you enter (for example, other people&apos;s details). You can download your
          household&apos;s data from the Insights page at any time.
        </P>
      </Section>

      <Section title="4. Bank connections">
        <P>
          Connecting a bank is optional. It is read-only: the app can see balances and payments, but cannot make payments or change anything
          at your bank. The connection is provided by Enable Banking under the EU Payment Services Directive (PSD2), through your own Enable
          Banking application, which you set up and keep in your own name there; you give your consent at your own bank, for up to 180 days.
          You can remove a bank in the app at any time. Banks decide which accounts they share and how often they can be read, so balances
          and payments may be late or incomplete.
        </P>
      </Section>

      <Section title="5. Not financial advice">
        <P>
          Budgets, forecasts, alerts and everything written by the AI features are estimates to help you plan. AI answers are generated
          automatically and can be wrong. Nothing in the app is financial, tax or legal advice: check important figures before you rely on
          them.
        </P>
      </Section>

      <Section title="6. Fair use">
        <P>Do not use the app to break the law, and do not:</P>
        <List>
          <li>try to reach data or accounts that aren&apos;t yours, or get around the app&apos;s security or limits;</li>
          <li>overload the service, or read it with automated tools;</li>
          <li>use it to send unwanted invitations or messages.</li>
        </List>
      </Section>

      <Section title="7. The service">
        <P>
          Household Hub is currently free. It is offered as it is: we work to keep it available and correct, but cannot promise that it will
          always be available or free of errors, and features may change. If we ever plan to charge for something, we will tell you before,
          and you can decide whether to continue.
        </P>
      </Section>

      <Section title="8. Liability">
        <P>
          As far as the law allows, we are not liable for indirect losses, or for decisions made on the basis of what the app shows. This
          does not limit liability for intent or gross negligence, or any rights you have as a consumer that cannot be excluded.
        </P>
      </Section>

      <Section title="9. Ending">
        <P>
          You can stop using the app at any time and ask us to delete your account at <ContactEmail />. We may suspend or close an account
          that breaks these terms, telling you why where we reasonably can.
        </P>
      </Section>

      <Section title="10. Changes and law">
        <P>
          If these terms change, the date at the top changes too, and we will tell you about significant changes before they take effect.
          These terms are governed by Greek law. If you are a consumer in another EU country, you keep the protection of its mandatory
          consumer laws, and you can also go to the courts where you live.
        </P>
      </Section>

      <Section title="11. Contact">
        <P>
          {OPERATOR.name}, Greece. Email: <ContactEmail />.
        </P>
      </Section>
    </>
  );
}

function TermsEl() {
  return (
    <>
      <P>
        Οι όροι αυτοί είναι συμφωνία ανάμεσα σε εσάς και τον {OPERATOR.nameEl}, που λειτουργεί το Household Hub ({OPERATOR.site}).
        Δημιουργώντας λογαριασμό ή χρησιμοποιώντας την εφαρμογή, τους αποδέχεστε. Το πώς χειριζόμαστε τα δεδομένα σας περιγράφεται στην{" "}
        <Link href="/privacy" className={linkClass}>
          πολιτική απορρήτου
        </Link>
        .
      </P>

      <Section title="1. Ο λογαριασμός σας">
        <List>
          <li>Πρέπει να είστε τουλάχιστον 18 ετών.</li>
          <li>
            Δώστε πραγματική διεύθυνση email και μην αποκαλύπτετε τον κωδικό σας. Είστε υπεύθυνοι για ό,τι γίνεται με τον λογαριασμό σας.
          </li>
          <li>
            Κάθε λογαριασμός είναι για ένα άτομο. Ενημερώστε μας στο <ContactEmail /> αν πιστεύετε ότι κάποιος άλλος χρησιμοποίησε τον δικό
            σας.
          </li>
        </List>
      </Section>

      <Section title="2. Νοικοκυριά και ρόλοι">
        <P>
          Όποιος δημιουργεί ένα νοικοκυριό είναι ο ιδιοκτήτης του. Ο ιδιοκτήτης μπορεί να προσκαλεί άλλους και να επιλέγει τον ρόλο τους
          (ιδιοκτήτης, συντάκτης ή αναγνώστης)· όλοι σε ένα νοικοκυριό βλέπουν τα δεδομένα του, όσο επιτρέπει ο ρόλος τους. Προσκαλείτε μόνο
          άτομα με τα οποία θέλετε να μοιραστείτε τα οικονομικά του νοικοκυριού σας. Ο ιδιοκτήτης μπορεί να αφαιρεί μέλη οποτεδήποτε.
        </P>
      </Section>

      <Section title="3. Τα δεδομένα σας">
        <P>
          Ό,τι καταχωρείτε παραμένει δικό σας. Μας επιτρέπετε να το αποθηκεύουμε και να το επεξεργαζόμαστε μόνο για να λειτουργεί η εφαρμογή
          για εσάς και το νοικοκυριό σας. Είστε υπεύθυνοι να έχετε το δικαίωμα να καταχωρείτε ό,τι καταχωρείτε (για παράδειγμα, στοιχεία
          άλλων προσώπων). Μπορείτε να κατεβάσετε τα δεδομένα του νοικοκυριού σας από τη σελίδα Αναλύσεις οποτεδήποτε.
        </P>
      </Section>

      <Section title="4. Σύνδεση τραπεζών">
        <P>
          Η σύνδεση τράπεζας είναι προαιρετική και μόνο για ανάγνωση: η εφαρμογή βλέπει υπόλοιπα και πληρωμές, αλλά δεν μπορεί να κάνει
          πληρωμές ούτε να αλλάξει τίποτα στην τράπεζά σας. Τη σύνδεση παρέχει η Enable Banking σύμφωνα με την Οδηγία για τις Υπηρεσίες
          Πληρωμών (PSD2), μέσω της δικής σας εφαρμογής Enable Banking, την οποία δημιουργείτε και διατηρείτε στο όνομά σας εκεί· δίνετε τη
          συγκατάθεσή σας στην ίδια την τράπεζα, για έως 180 ημέρες. Μπορείτε να αφαιρέσετε μια τράπεζα από την εφαρμογή οποτεδήποτε. Οι
          τράπεζες αποφασίζουν ποιους λογαριασμούς μοιράζονται και πόσο συχνά μπορούν να διαβαστούν, οπότε τα υπόλοιπα και οι πληρωμές
          μπορεί να καθυστερούν ή να είναι ελλιπή.
        </P>
      </Section>

      <Section title="5. Όχι οικονομικές συμβουλές">
        <P>
          Οι προϋπολογισμοί, οι προβλέψεις, οι ειδοποιήσεις και ό,τι γράφουν οι λειτουργίες AI είναι εκτιμήσεις που σας βοηθούν να
          σχεδιάζετε. Οι απαντήσεις του AI παράγονται αυτόματα και μπορεί να είναι λανθασμένες. Τίποτα στην εφαρμογή δεν αποτελεί
          οικονομική, φορολογική ή νομική συμβουλή: ελέγχετε τα σημαντικά ποσά πριν βασιστείτε σε αυτά.
        </P>
      </Section>

      <Section title="6. Θεμιτή χρήση">
        <P>Μη χρησιμοποιείτε την εφαρμογή για παράνομους σκοπούς, και μην:</P>
        <List>
          <li>
            επιχειρείτε πρόσβαση σε δεδομένα ή λογαριασμούς που δεν είναι δικοί σας, ή παράκαμψη της ασφάλειας ή των ορίων της εφαρμογής·
          </li>
          <li>υπερφορτώνετε την υπηρεσία ή τη διαβάζετε με αυτοματοποιημένα εργαλεία·</li>
          <li>τη χρησιμοποιείτε για ανεπιθύμητες προσκλήσεις ή μηνύματα.</li>
        </List>
      </Section>

      <Section title="7. Η υπηρεσία">
        <P>
          Το Household Hub είναι προς το παρόν δωρεάν και προσφέρεται ως έχει: φροντίζουμε να είναι διαθέσιμο και σωστό, αλλά δεν μπορούμε
          να υποσχεθούμε ότι θα είναι πάντα διαθέσιμο ή χωρίς σφάλματα, και οι λειτουργίες μπορεί να αλλάξουν. Αν ποτέ σχεδιάσουμε χρέωση
          για κάτι, θα σας ενημερώσουμε από πριν και θα αποφασίσετε αν θα συνεχίσετε.
        </P>
      </Section>

      <Section title="8. Ευθύνη">
        <P>
          Στον βαθμό που επιτρέπει ο νόμος, δεν ευθυνόμαστε για έμμεσες ζημίες ή για αποφάσεις που λαμβάνονται με βάση όσα δείχνει η
          εφαρμογή. Αυτό δεν περιορίζει την ευθύνη για δόλο ή βαριά αμέλεια, ούτε δικαιώματα που έχετε ως καταναλωτής και δεν μπορούν να
          αποκλειστούν.
        </P>
      </Section>

      <Section title="9. Λήξη">
        <P>
          Μπορείτε να σταματήσετε να χρησιμοποιείτε την εφαρμογή οποτεδήποτε και να ζητήσετε τη διαγραφή του λογαριασμού σας στο{" "}
          <ContactEmail />. Μπορούμε να αναστείλουμε ή να κλείσουμε λογαριασμό που παραβιάζει αυτούς τους όρους, εξηγώντας τον λόγο όπου
          είναι εύλογα εφικτό.
        </P>
      </Section>

      <Section title="10. Αλλαγές και εφαρμοστέο δίκαιο">
        <P>
          Αν αλλάξουν αυτοί οι όροι, αλλάζει και η ημερομηνία στην κορυφή, και θα σας ενημερώσουμε για σημαντικές αλλαγές πριν ισχύσουν. Οι
          όροι διέπονται από το ελληνικό δίκαιο. Αν είστε καταναλωτής σε άλλη χώρα της ΕΕ, διατηρείτε την προστασία των αναγκαστικών
          διατάξεων για τους καταναλωτές της χώρας σας και μπορείτε να προσφύγετε και στα δικαστήρια του τόπου κατοικίας σας.
        </P>
      </Section>

      <Section title="11. Επικοινωνία">
        <P>
          {OPERATOR.nameEl}, Ελλάδα. Email: <ContactEmail />.
        </P>
      </Section>
    </>
  );
}
