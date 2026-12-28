# Private data is saved only in local mode until login exists

The Site is public, and some applets hold private data, such as finances and vehicle details. Private data must not sit on a public server, however well it is secured, so the same code runs in two modes. In local mode, turned on explicitly by `dev.cmd`, private data is saved to PostgreSQL on the same machine, with no login, and nothing outside that machine can reach it. On the public Site, the endpoints that save private data do not exist: the same screens work, but entries stay in the browser and are lost on leaving.

## Considered Options

- **Login first, one hosted database**: rejected, because a login bug or database breach would expose the data.
- **Detect a local run automatically**: rejected, because a wrong guess in production would expose the endpoints. Leaving the mode off is the safe failure.
- **Encrypt in the browser with the user's passphrase**: rejected for now. A forgotten passphrase loses the data, and users must still trust the code the Site serves.

## Consequences

- Private data belongs to a user from the start. Local mode has one user, created automatically, so login can add more without restructuring.
- Rules needed in both modes, such as totals, live in the UI.
- Once login exists, the public Site can save too. Whoever runs the Site could then read that data, and the Site must say so.
