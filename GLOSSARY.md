# Glossary

## General

**Site**:
The whole product behind calebwarner.xyz: UI, backend and database. Synonym for calebs-website.
_Avoid_: app, project

**Applet**:
One of the self-contained tools on the site.
_Avoid_: app, mini-app, feature, tool, page

**Home**:
The site's intro page, which welcomes visitors and explains that this is a personal project of useful tools. It is not an applet.
_Avoid_: landing page, homepage

**User**:
A person whose private data the site keeps separate from everyone else's. Local mode has exactly one.
_Avoid_: account, member

**Local mode**:
The site running on the user's own machine with saving of private data turned on and no sign-in. Off unless turned on.
_Avoid_: dev mode, offline mode

**Personal database**:
The database on the maintainer's machine that holds their real private data. Never used by tests or AI agents.
_Avoid_: local database, dev database

**Test database**:
The disposable database with fake data that tests and AI agents use.

**Sign in**:
To prove which user you are, so that the public site can save your private data.
_Avoid_: log in, login

## Finance Review

**Finance Review**:
The applet for reviewing assets, liabilities, net worth and spending against a budget.
_Avoid_: Finance, Finance Workflow, finance app

**Review**:
One pass through Finance Review, covering a range of months.
_Avoid_: report, snapshot

**Step**:
One screen of a review, such as Assets or Summary.
_Avoid_: page, component

**Asset**:
Something owned that has a money value, such as a savings balance.
_Avoid_: account

**Liability**:
Money owed, such as a credit card balance.
_Avoid_: debt

**Net worth**:
Total assets minus total liabilities.

**Bucket**:
A spending category, such as Groceries.
_Avoid_: category

**Target**:
The most you plan to spend in a bucket per month.
_Avoid_: budget

**Actual**:
The amount spent in a bucket over a review's months.
_Avoid_: spent

**CSV mapping**:
What a user chose for a name in a CSV that no bucket has: the bucket it goes to, or to ignore it. It is remembered across reviews.
_Avoid_: rule, alias

**Checklist**:
A step listing reminders to tick off. A review can have several, each with its own title.
_Avoid_: todo, to-do list

## Vehicle Report

**Vehicle Report**:
The applet that records maintenance on a vehicle and produces a report.
_Avoid_: vehicle maintenance report, car maintenance record

**Report**:
The PDF that Vehicle Report generates. Exception: its filename says "Maintenance Record", to match reports already on file.
_Avoid_: record

**Owner**:
The person who owns the vehicle, does the maintenance and signs the report.
_Avoid_: mechanic, customer

**Vehicle**:
The thing being maintained, identified by make, model, year, license plate and VIN.
_Avoid_: car

**Vehicle profile**:
A saved vehicle and owner that can be picked to fill in the form.
_Avoid_: car, preset

**Maintenance**:
All the work recorded on a vehicle, including fixes.
_Avoid_: repair

**Service**:
One line of maintenance work, such as an oil change.
_Avoid_: repair, job

**Part**:
An item used in maintenance, listed with its quantity and unit cost.
_Avoid_: material, supply

**Attachment**:
An image or PDF, such as a receipt, added to the end of a report.
_Avoid_: upload, file

## Punsite

**Punsite**:
The applet for finding, storing, creating and sharing puns.
_Avoid_: PunSite, pun app

**Pun**:
Text that plays on two or more meanings of a word, or on words that sound alike.
_Avoid_: joke

**Pun of the Day**:
The single pun featured in Punsite, changing daily.
_Avoid_: daily pun

## Workout Timer

**Workout Timer**:
The applet that times you through a workout, advancing automatically.
_Avoid_: workout app

**Workout**:
An ordered list of exercises done in one sitting.
_Avoid_: routine

**Built-in workout**:
A workout that comes with the site, such as Abs. Everyone can see it and nobody can change it, but a user can copy it.
_Avoid_: shared workout, default workout

**Exercise**:
One named, timed item in a workout, such as Plank or a rest.
_Avoid_: interval, set
