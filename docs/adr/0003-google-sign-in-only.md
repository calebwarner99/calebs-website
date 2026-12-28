# Google is the only way to sign in

People sign in to the public Site with Google, and there is no password option. Storing passwords would also mean verifying email addresses, sending reset links and defending against password guessing, for a personal project whose maintainer would rather not hold any of it. The Site asks Google only for a permanent id and a name, never an email address.

## Considered Options

- **Passwords, self-hosted**: rejected. Hashing them well is the easy part; recovery, email delivery and abuse are the ongoing cost.
- **Both**: rejected, because it keeps all of that cost.

## Consequences

- People without a Google account can't sign in. They can still use every applet, without saving on the public Site.
- A user is identified by Google's permanent id, not by email or name, so another provider can be added later.
- The Site can't contact its users, so it can't warn them before deleting data. It never deletes data for inactivity.
