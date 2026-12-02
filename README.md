# RC Track Designer

A web application for designing and saving RC car racing track layouts.

## Planned features

- User registration and login
- Save and edit track layouts
- Named club track-piece sets
- Straight and oval-end track pieces
- Configurable track dimensions
- 1 metre grid
- Rostrum positioning
- 45-degree rotation
- Smart piece-length labels
- Firebase authentication and Firestore storage
- Vercel deployment

## Technology

- Next.js
- TypeScript
- React
- Firebase
- Vercel

## Official tracks and club representatives

- Administrators can create clubs in `/admin`.
- Administrators can assign a `clubRep` profile to exactly one club.
- A Club Rep can only publish an official track for their assigned club.
- Administrators can publish official tracks for any club.
- Marking a track as an official track automatically makes it public.
- Official tracks display an `OFFICIAL TRACK` badge in the public track browser and designer.
- The official-track fields stored on `trackDesigns` are `officialClubTrack`, `officialClubId`, `officialClubName`, `officialClubTrackBy` and `officialClubTrackAt`.

### Firestore rules

The project includes `firestore.rules` and `firebase.json`. Deploy these rules to Firebase before using the official-track permissions in production; the UI restrictions are not the security boundary.

If you use the Firebase CLI from the project directory, deploy the Firestore rules with:

```bash
firebase deploy --only firestore:rules
```
