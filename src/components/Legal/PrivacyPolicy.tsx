// The privacy policy (/privacy), in English and Greek. Keep both versions saying the same thing, and
// keep them true to the code: what is stored, who receives it, and for how long. Change
// LEGAL_UPDATED (LegalDocument.tsx) with every edit.
import Link from "next/link";
import type { Locale } from "@/i18n/config";
import { ContactEmail, ExternalLink, List, OPERATOR, P, Section } from "./LegalDocument";

export default function PrivacyPolicy({ locale }: { locale: Locale }) {
  return locale === "el" ? <PrivacyEl /> : <PrivacyEn />;
}

function PrivacyEn() {
  return (
    <>
      <P>
        This policy explains what personal data Household Hub ({OPERATOR.site}) collects, why, who else handles it, and the rights you have
        under the EU General Data Protection Regulation (GDPR).
      </P>

      <Section title="1. Who is responsible">
        <P>
          Household Hub is run by {OPERATOR.name}, a private individual in Greece, who is the controller of your personal data. For any
          question or request about your data, write to <ContactEmail />.
        </P>
      </Section>

      <Section title="2. What we collect">
        <List>
          <li>
            <strong>Your account:</strong> name, email address and password (stored only as a one-way hash, never in readable form), and a
            profile photo if you upload one. If you sign in with Google, we receive your name, email address and Google profile picture from
            Google.
          </li>
          <li>
            <strong>Your household&apos;s data:</strong> what you and the other members enter: expenses, categories and their limits,
            income, bills, savings goals, reminders and tasks, the household&apos;s name, currency and time zone, and the email addresses of
            people invited to join.
          </li>
          <li>
            <strong>Imported bank statements:</strong> the file is read to show you a preview; only the rows you choose to import are saved,
            as expenses. The file itself is not kept.
          </li>
          <li>
            <strong>Connected banks</strong> (only if a household owner connects one): the account names, a masked account number (IBAN),
            currency, balances, and the payments going out of the account (date, amount, description and the bank&apos;s reference). You log
            in on your bank&apos;s own website: we never see or store your bank login details, and the access is read-only.
          </li>
          <li>
            <strong>Your Enable Banking application</strong> (only if the owner sets up bank connections): its id and name, and its private
            key. The key is stored encrypted and used only to read the accounts linked to that application.
          </li>
          <li>
            <strong>Sign-in and security:</strong> for each signed-in device, its IP address, browser and operating system, and when it was
            last used. You can see these on the Account page and sign out other devices. To stop password guessing, we also count attempts
            under a scrambled code made from the email or IP address, not the address itself, and delete it within about a day.
          </li>
          <li>
            <strong>Preferences:</strong> your language and colour theme.
          </li>
          <li>
            <strong>Technical logs:</strong> page views, speed measurements and error messages, without user ids, cookies or search terms.
            Our hosting provider also keeps standard request logs, including IP addresses, for a short time.
          </li>
        </List>
        <P>We do not show advertising, sell your data, or use it for marketing profiles.</P>
      </Section>

      <Section title="3. Why we use it, and on what legal basis">
        <List>
          <li>
            <strong>To provide the service you signed up for</strong> (GDPR Art. 6(1)(b), performance of a contract): your account, your
            household&apos;s budget, sharing it with the members, and the emails it needs (confirming your address, password resets,
            invitations, and reminders you turned on).
          </li>
          <li>
            <strong>Bank connections, statement imports and the AI features</strong> run only when you ask for them (Art. 6(1)(b)). For a
            bank connection you also give your consent to your bank, which you can withdraw at any time.
          </li>
          <li>
            <strong>To keep the service secure and working</strong> (Art. 6(1)(f), legitimate interests): sign-in records, protection
            against abuse, and finding and fixing errors.
          </li>
        </List>
      </Section>

      <Section title="4. Who else receives it">
        <P>
          The members of your household see the household&apos;s data, according to the role the owner gave them. Apart from them, only
          these service providers handle personal data, each only to do its part:
        </P>
        <List>
          <li>
            <strong>Vercel</strong> (hosting of the application; it runs in the Frankfurt region) and <strong>Supabase</strong> (the
            database, in Frankfurt).
          </li>
          <li>
            <strong>Resend</strong>: sends the app&apos;s emails (the recipient&apos;s address and the email&apos;s content).
          </li>
          <li>
            <strong>Google</strong>: only if you choose &ldquo;Continue with Google&rdquo; to sign in.
          </li>
          <li>
            <strong>Enable Banking</strong> (Finland): provides the connection to banks under the EU Payment Services Directive (PSD2),
            through the household&apos;s own Enable Banking application, when a bank is connected.
          </li>
          <li>
            <strong>The AI provider</strong> (Google&apos;s Gemini or Anthropic&apos;s Claude), only when someone uses &ldquo;Month in
            review&rdquo; or &ldquo;Ask AI&rdquo;. What is sent: dates, amounts, descriptions, category names and totals, and for Ask AI the
            question and the conversation. No names of people and no email addresses. With Google&apos;s free tier, Google may use what is
            sent to improve its products; the app says so next to these features. Conversations with Ask AI are not stored.
          </li>
          <li>
            <strong>Have I Been Pwned</strong>: when you choose a password, the first 5 characters of a hash of it are sent to check whether
            it appears in known data breaches. Your password itself never leaves the app.
          </li>
        </List>
        <P>
          Some of these providers are based in, or use companies in, the United States. Where personal data leaves the European Economic
          Area, it is protected by the safeguards the GDPR requires, such as the European Commission&apos;s standard contractual clauses or
          the EU-US Data Privacy Framework.
        </P>
      </Section>

      <Section title="5. Cookies and data on your device">
        <P>
          We use only cookies that the app needs to work, so we don&apos;t ask for consent to them: the sign-in (session) cookie, your
          language and theme, and a short-lived cookie that protects a bank login while you are at the bank. There are no advertising,
          analytics or tracking cookies.
        </P>
        <P>
          So that the app opens without a connection, your browser keeps a copy of the main pages as you last loaded them, on your device
          only. Signing out deletes it.
        </P>
      </Section>

      <Section title="6. How long we keep it">
        <List>
          <li>Your account and household data: for as long as you have an account.</li>
          <li>Sign-in sessions: they end after 30 days; links in emails stop working after 24 hours.</li>
          <li>
            Bank connections: the bank&apos;s consent lasts up to 180 days. Removing a bank deletes its accounts and the payments waiting
            for review; expenses you already imported stay. Removing your Enable Banking application deletes its key and every bank
            connection.
          </li>
          <li>AI month summaries: kept until that month&apos;s data changes and a new one is written.</li>
          <li>Technical logs: a short time, for finding errors.</li>
          <li>
            If you ask us to delete your account, we delete it and your personal data within 30 days. Occasional backup copies are replaced
            over time and are not used for anything else.
          </li>
        </List>
      </Section>

      <Section title="7. Your rights">
        <P>Under the GDPR you can ask us to:</P>
        <List>
          <li>give you a copy of your personal data (access), or a machine-readable copy (portability);</li>
          <li>correct it (much of it you can change yourself, on the Account page);</li>
          <li>delete it, or restrict how we use it;</li>
          <li>stop using it where we rely on legitimate interests (objection).</li>
        </List>
        <P>
          You can download the household&apos;s data yourself as an Excel file from the Insights page. For anything else, write to{" "}
          <ContactEmail />; we answer within one month. You can also complain to the Hellenic Data Protection Authority (
          <ExternalLink href="https://www.dpa.gr">www.dpa.gr</ExternalLink>) or the authority in your own EU country.
        </P>
      </Section>

      <Section title="8. Security">
        <P>
          All traffic is encrypted (HTTPS), passwords are stored only as hashes, each person sees only their own household&apos;s data and
          only what their role allows, and you can review and end your sign-ins at any time.
        </P>
      </Section>

      <Section title="9. Children">
        <P>Household Hub is meant for adults. People under 18 should not create an account.</P>
      </Section>

      <Section title="10. Changes to this policy">
        <P>
          If this policy changes, the date at the top changes too. We will tell you about significant changes by email or in the app before
          they take effect. See also the{" "}
          <Link href="/terms" className="text-cyan-300 hover:underline">
            terms of use
          </Link>
          .
        </P>
      </Section>
    </>
  );
}

function PrivacyEl() {
  return (
    <>
      <P>
        Αυτή η πολιτική εξηγεί ποια προσωπικά δεδομένα συλλέγει το Household Hub ({OPERATOR.site}), γιατί, ποιος άλλος τα επεξεργάζεται, και
        τα δικαιώματά σας σύμφωνα με τον Γενικό Κανονισμό για την Προστασία Δεδομένων (ΓΚΠΔ).
      </P>

      <Section title="1. Ποιος είναι υπεύθυνος">
        <P>
          Το Household Hub λειτουργεί ο {OPERATOR.nameEl}, ιδιώτης στην Ελλάδα, ο οποίος είναι ο υπεύθυνος επεξεργασίας των προσωπικών σας
          δεδομένων. Για κάθε ερώτηση ή αίτημα σχετικά με τα δεδομένα σας, γράψτε στο <ContactEmail />.
        </P>
      </Section>

      <Section title="2. Τι συλλέγουμε">
        <List>
          <li>
            <strong>Ο λογαριασμός σας:</strong> όνομα, διεύθυνση email και κωδικός (αποθηκεύεται μόνο ως μη αναστρέψιμο hash, ποτέ σε
            αναγνώσιμη μορφή), και φωτογραφία προφίλ αν ανεβάσετε. Αν συνδεθείτε με Google, λαμβάνουμε από τη Google το όνομα, το email και
            τη φωτογραφία προφίλ σας.
          </li>
          <li>
            <strong>Τα δεδομένα του νοικοκυριού σας:</strong> ό,τι καταχωρείτε εσείς και τα άλλα μέλη: έξοδα, κατηγορίες και όριά τους,
            εισόδημα, λογαριασμούς, στόχους αποταμίευσης, υπενθυμίσεις και εργασίες, το όνομα, το νόμισμα και τη ζώνη ώρας του νοικοκυριού,
            και τα email όσων προσκαλούνται να συμμετάσχουν.
          </li>
          <li>
            <strong>Εισαγωγή κινήσεων τράπεζας:</strong> το αρχείο διαβάζεται για να σας δείξει προεπισκόπηση· αποθηκεύονται μόνο οι γραμμές
            που επιλέγετε να εισαγάγετε, ως έξοδα. Το ίδιο το αρχείο δεν φυλάσσεται.
          </li>
          <li>
            <strong>Συνδεδεμένες τράπεζες</strong> (μόνο αν ο ιδιοκτήτης του νοικοκυριού συνδέσει μία): τα ονόματα των λογαριασμών, ο
            αριθμός λογαριασμού (IBAN) με κρυμμένα ψηφία, το νόμισμα, τα υπόλοιπα, και οι πληρωμές που βγαίνουν από τον λογαριασμό
            (ημερομηνία, ποσό, αιτιολογία και αναφορά της τράπεζας). Συνδέεστε στον ιστότοπο της ίδιας της τράπεζας: δεν βλέπουμε ούτε
            αποθηκεύουμε τους κωδικούς σας στην τράπεζα, και η πρόσβαση είναι μόνο για ανάγνωση.
          </li>
          <li>
            <strong>Η εφαρμογή σας στο Enable Banking</strong> (μόνο αν ο ιδιοκτήτης ρυθμίσει τη σύνδεση τραπεζών): το id και το όνομά της,
            και το ιδιωτικό της κλειδί. Το κλειδί αποθηκεύεται κρυπτογραφημένο και χρησιμοποιείται μόνο για την ανάγνωση των λογαριασμών που
            είναι συνδεδεμένοι με αυτή την εφαρμογή.
          </li>
          <li>
            <strong>Σύνδεση και ασφάλεια:</strong> για κάθε συσκευή που είναι συνδεδεμένη, η διεύθυνση IP, ο φυλλομετρητής και το
            λειτουργικό σύστημα, και πότε χρησιμοποιήθηκε τελευταία φορά. Τα βλέπετε στη σελίδα Λογαριασμός, όπου μπορείτε να αποσυνδέσετε
            άλλες συσκευές. Για να εμποδίζουμε όσους μαντεύουν κωδικούς, μετράμε επίσης τις προσπάθειες με έναν κρυπτογραφημένο κωδικό που
            προκύπτει από το email ή τη διεύθυνση IP, όχι με την ίδια τη διεύθυνση, και τον διαγράφουμε μέσα σε περίπου μία ημέρα.
          </li>
          <li>
            <strong>Προτιμήσεις:</strong> η γλώσσα και το θέμα χρωμάτων σας.
          </li>
          <li>
            <strong>Τεχνικά αρχεία καταγραφής:</strong> προβολές σελίδων, μετρήσεις ταχύτητας και μηνύματα σφαλμάτων, χωρίς αναγνωριστικά
            χρηστών, cookies ή όρους αναζήτησης. Ο πάροχος φιλοξενίας κρατά επίσης τα συνήθη αρχεία αιτημάτων, μαζί με διευθύνσεις IP, για
            μικρό διάστημα.
          </li>
        </List>
        <P>Δεν προβάλλουμε διαφημίσεις, δεν πουλάμε τα δεδομένα σας και δεν τα χρησιμοποιούμε για προφίλ μάρκετινγκ.</P>
      </Section>

      <Section title="3. Γιατί τα χρησιμοποιούμε και με ποια νομική βάση">
        <List>
          <li>
            <strong>Για να παρέχουμε την υπηρεσία για την οποία εγγραφήκατε</strong> (άρθρο 6 παρ. 1 στοιχ. β΄ ΓΚΠΔ, εκτέλεση σύμβασης): ο
            λογαριασμός σας, ο προϋπολογισμός του νοικοκυριού, η κοινή χρήση του με τα μέλη, και τα email που χρειάζονται (επιβεβαίωση
            διεύθυνσης, επαναφορά κωδικού, προσκλήσεις και υπενθυμίσεις που ενεργοποιήσατε).
          </li>
          <li>
            <strong>Η σύνδεση τραπεζών, η εισαγωγή κινήσεων και οι λειτουργίες AI</strong> εκτελούνται μόνο όταν τις ζητάτε (άρθρο 6 παρ. 1
            στοιχ. β΄). Για τη σύνδεση τράπεζας δίνετε επίσης τη συγκατάθεσή σας στην τράπεζα, την οποία μπορείτε να ανακαλέσετε
            οποτεδήποτε.
          </li>
          <li>
            <strong>Για να παραμένει η υπηρεσία ασφαλής και λειτουργική</strong> (άρθρο 6 παρ. 1 στοιχ. στ΄, έννομο συμφέρον): αρχεία
            συνδέσεων, προστασία από κατάχρηση, εντοπισμός και διόρθωση σφαλμάτων.
          </li>
        </List>
      </Section>

      <Section title="4. Ποιος άλλος τα λαμβάνει">
        <P>
          Τα μέλη του νοικοκυριού σας βλέπουν τα δεδομένα του νοικοκυριού, ανάλογα με τον ρόλο που τους έδωσε ο ιδιοκτήτης. Πέρα από αυτά,
          προσωπικά δεδομένα επεξεργάζονται μόνο οι παρακάτω πάροχοι, ο καθένας μόνο για το δικό του μέρος:
        </P>
        <List>
          <li>
            <strong>Vercel</strong> (φιλοξενία της εφαρμογής· λειτουργεί στην περιοχή της Φρανκφούρτης) και <strong>Supabase</strong> (η
            βάση δεδομένων, στη Φρανκφούρτη).
          </li>
          <li>
            <strong>Resend</strong>: στέλνει τα email της εφαρμογής (τη διεύθυνση του παραλήπτη και το περιεχόμενο του email).
          </li>
          <li>
            <strong>Google</strong>: μόνο αν επιλέξετε «Συνέχεια με Google» για να συνδεθείτε.
          </li>
          <li>
            <strong>Enable Banking</strong> (Φινλανδία): παρέχει τη σύνδεση με τις τράπεζες σύμφωνα με την Οδηγία για τις Υπηρεσίες Πληρωμών
            (PSD2), μέσω της εφαρμογής Enable Banking του ίδιου του νοικοκυριού, όταν συνδεθεί τράπεζα.
          </li>
          <li>
            <strong>Ο πάροχος AI</strong> (Gemini της Google ή Claude της Anthropic), μόνο όταν κάποιος χρησιμοποιεί τη «Ο μήνας με μια
            ματιά» ή το «Ρωτήστε το AI». Τι αποστέλλεται: ημερομηνίες, ποσά, περιγραφές, ονόματα και σύνολα κατηγοριών, και για το «Ρωτήστε
            το AI» η ερώτηση και η συζήτηση. Όχι ονόματα προσώπων ούτε διευθύνσεις email. Στο δωρεάν πρόγραμμα της Google, η Google μπορεί
            να χρησιμοποιεί ό,τι αποστέλλεται για να βελτιώνει τα προϊόντα της· η εφαρμογή το αναφέρει δίπλα σε αυτές τις λειτουργίες. Οι
            συζητήσεις με το AI δεν αποθηκεύονται.
          </li>
          <li>
            <strong>Have I Been Pwned</strong>: όταν ορίζετε κωδικό, οι 5 πρώτοι χαρακτήρες ενός hash του αποστέλλονται για έλεγχο αν
            εμφανίζεται σε γνωστές διαρροές δεδομένων. Ο ίδιος ο κωδικός σας δεν φεύγει ποτέ από την εφαρμογή.
          </li>
        </List>
        <P>
          Ορισμένοι από αυτούς τους παρόχους έχουν έδρα ή χρησιμοποιούν εταιρείες στις Ηνωμένες Πολιτείες. Όταν προσωπικά δεδομένα
          διαβιβάζονται εκτός του Ευρωπαϊκού Οικονομικού Χώρου, προστατεύονται με τις εγγυήσεις που απαιτεί ο ΓΚΠΔ, όπως οι τυποποιημένες
          συμβατικές ρήτρες της Ευρωπαϊκής Επιτροπής ή το Πλαίσιο Προστασίας Δεδομένων ΕΕ-ΗΠΑ.
        </P>
      </Section>

      <Section title="5. Cookies και δεδομένα στη συσκευή σας">
        <P>
          Χρησιμοποιούμε μόνο cookies απαραίτητα για τη λειτουργία της εφαρμογής, γι&apos; αυτό δεν ζητάμε συγκατάθεση: το cookie σύνδεσης,
          τη γλώσσα και το θέμα σας, και ένα cookie μικρής διάρκειας που προστατεύει τη σύνδεση με την τράπεζα όσο βρίσκεστε στον ιστότοπό
          της. Δεν υπάρχουν cookies διαφήμισης, στατιστικών ή παρακολούθησης.
        </P>
        <P>
          Για να ανοίγει η εφαρμογή χωρίς σύνδεση, ο περιηγητής σας κρατά ένα αντίγραφο των βασικών σελίδων όπως τις φορτώσατε τελευταία
          φορά, μόνο στη συσκευή σας. Διαγράφεται όταν αποσυνδεθείτε.
        </P>
      </Section>

      <Section title="6. Πόσο καιρό τα κρατάμε">
        <List>
          <li>Ο λογαριασμός σας και τα δεδομένα του νοικοκυριού: όσο έχετε λογαριασμό.</li>
          <li>Οι συνδέσεις λήγουν μετά από 30 ημέρες· οι σύνδεσμοι στα email παύουν να ισχύουν μετά από 24 ώρες.</li>
          <li>
            Συνδέσεις τραπεζών: η συγκατάθεση στην τράπεζα διαρκεί έως 180 ημέρες. Η αφαίρεση μιας τράπεζας διαγράφει τους λογαριασμούς της
            και τις πληρωμές που περιμένουν έλεγχο· τα έξοδα που έχετε ήδη εισαγάγει παραμένουν. Η αφαίρεση της εφαρμογής σας στο Enable
            Banking διαγράφει το κλειδί της και όλες τις συνδέσεις τραπεζών.
          </li>
          <li>Οι συνόψεις μήνα από AI: μέχρι να αλλάξουν τα δεδομένα του μήνα και να γραφτεί νέα.</li>
          <li>Τα τεχνικά αρχεία καταγραφής: για μικρό διάστημα, για τον εντοπισμό σφαλμάτων.</li>
          <li>
            Αν μας ζητήσετε να διαγράψουμε τον λογαριασμό σας, τον διαγράφουμε μαζί με τα προσωπικά σας δεδομένα μέσα σε 30 ημέρες. Τα
            περιστασιακά αντίγραφα ασφαλείας αντικαθίστανται με τον χρόνο και δεν χρησιμοποιούνται για τίποτε άλλο.
          </li>
        </List>
      </Section>

      <Section title="7. Τα δικαιώματά σας">
        <P>Σύμφωνα με τον ΓΚΠΔ μπορείτε να μας ζητήσετε:</P>
        <List>
          <li>αντίγραφο των προσωπικών σας δεδομένων (πρόσβαση) ή σε μηχαναγνώσιμη μορφή (φορητότητα)·</li>
          <li>τη διόρθωσή τους (τα περισσότερα μπορείτε να τα αλλάξετε μόνοι σας, στη σελίδα Λογαριασμός)·</li>
          <li>τη διαγραφή τους ή τον περιορισμό της χρήσης τους·</li>
          <li>να σταματήσουμε τη χρήση τους όπου βασιζόμαστε σε έννομο συμφέρον (εναντίωση).</li>
        </List>
        <P>
          Μπορείτε να κατεβάσετε μόνοι σας τα δεδομένα του νοικοκυριού σε αρχείο Excel από τη σελίδα Αναλύσεις. Για οτιδήποτε άλλο, γράψτε
          στο <ContactEmail />· απαντάμε μέσα σε έναν μήνα. Μπορείτε επίσης να υποβάλετε καταγγελία στην Αρχή Προστασίας Δεδομένων
          Προσωπικού Χαρακτήρα (<ExternalLink href="https://www.dpa.gr">www.dpa.gr</ExternalLink>) ή στην αντίστοιχη αρχή της χώρας σας στην
          ΕΕ.
        </P>
      </Section>

      <Section title="8. Ασφάλεια">
        <P>
          Όλη η επικοινωνία είναι κρυπτογραφημένη (HTTPS), οι κωδικοί αποθηκεύονται μόνο ως hash, ο καθένας βλέπει μόνο τα δεδομένα του
          δικού του νοικοκυριού και μόνο όσα επιτρέπει ο ρόλος του, και μπορείτε οποτεδήποτε να δείτε και να τερματίσετε τις συνδέσεις σας.
        </P>
      </Section>

      <Section title="9. Ανήλικοι">
        <P>Το Household Hub απευθύνεται σε ενήλικες. Άτομα κάτω των 18 ετών δεν πρέπει να δημιουργούν λογαριασμό.</P>
      </Section>

      <Section title="10. Αλλαγές σε αυτή την πολιτική">
        <P>
          Αν αλλάξει αυτή η πολιτική, αλλάζει και η ημερομηνία στην κορυφή. Για σημαντικές αλλαγές θα σας ενημερώσουμε με email ή μέσα στην
          εφαρμογή πριν ισχύσουν. Δείτε επίσης τους{" "}
          <Link href="/terms" className="text-cyan-300 hover:underline">
            όρους χρήσης
          </Link>
          .
        </P>
      </Section>
    </>
  );
}
