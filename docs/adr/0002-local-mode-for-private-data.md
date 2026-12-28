# Private data is saved in local mode, or on the public Site by users who accept the risk

The Site is public, and some applets hold private data, such as finances and vehicle details. The maintainer's own private data must not sit on a public server, however well it is secured, so the same code runs in two modes. In local mode, turned on explicitly by `dev.cmd`, private data is saved to PostgreSQL on the same machine, with no sign-in, and nothing outside that machine can reach it. On the public Site, the same screens work, but entries stay in the browser and are lost on leaving, unless a user signs in and accepts the risk of saving there. Until sign-in exists, the endpoints that save private data do not exist on the public Site.

## Considered Options

- **Sign-in only, one hosted database**: rejected, because a sign-in bug or database breach would expose the maintainer's data too. Other people can choose to take that risk for their own data.
- **Detect a local run automatically**: rejected, because a wrong guess in production would expose the endpoints. Leaving the mode off is the safe failure.
- **Encrypt in the browser with the user's passphrase**: rejected for now. A forgotten passphrase loses the data, and users must still trust the code the Site serves.

## Consequences

- Private data belongs to a user from the start. Local mode has one user, created automatically, so sign-in can add more without restructuring.
- Rules needed in both modes, such as totals, live in the UI.
- Once sign-in exists, the public Site can save too. Whoever runs the Site could then read that data, and the Site must say so plainly before anyone saves.
- Local mode stays after sign-in exists, and never needs it.
