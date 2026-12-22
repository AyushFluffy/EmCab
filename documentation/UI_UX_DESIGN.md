# EmCab – UI/UX Design

## Principles
- **Speed under stress**: the booking screen is one page — map on top, a bottom sheet with location mode, service list with prices, one big red "Book" button.
- **Uber/Rapido-inspired**: black/white base, card-style bottom sheet, rounded service tiles with price, monospace-free clean sans (system UI stack).
- **Emergency accent**: red (`#E11D2E`) for primary actions and live status; green for success; amber for waiting.
- **Mobile-first**: full-height map with sheet below on phones; side panel + map on ≥900 px.

## Screens
| Route | Screen | Key elements |
|---|---|---|
| `/` | Landing | hero, "Book an ambulance", "Drive with EmCab", tiers & prices |
| `/login` | Login | email/phone + password |
| `/register` | Citizen sign-up | name, email, phone, password |
| `/driver/register` | Driver sign-up | user fields + company token + vehicle/licence; "already have an account? redeem token" |
| `/book` | Citizen home | For a person / For a pet switch (pets: dog/cat/other, vet clinic instead of hospital), map, Auto (GPS) / Manual (pin) toggle, optional hospital pin, address, notes, service tiles with live estimate + nearby driver count, Book |
| `/booking/:id` | Live trip | status stepper, driver card (name, phone call link, vehicle), live map (pickup + driver marker), ETA, Change service (+₹1000), Cancel; on completion: invoice table, treatment description, "Get well soon — good luck" |
| `/pets` | My pets | pet cards (photo, details, vaccination reminder), add / edit / delete, Book a ride |
| `/history` | Citizen history | list of bookings with status chips |
| `/driver` | Driver dashboard | Online toggle, GPS status, incoming offer card with 30 s countdown (Accept/Reject), active trip with Arrived → Patient on board → Complete (report form), map |
| `/driver/trips` | Driver history | trips & earnings |
| `/admin` | Admin dashboard | stat cards, tabs: Bookings, Drivers, Users, Tokens (issue/revoke, copy), Pricing (inline edit) |

## Navigation
Top bar: logo, role switch pill (Citizen ⇄ Driver) when the user has a driver profile, history link, logout. Admins see "Admin".

## States
- Loading spinners on every async action; errors shown inline in red banners.
- GPS denied → automatic hint to use Manual pin.
- No drivers → clear "No ambulance available nearby" message with retry.

## Accessibility
Buttons ≥ 44 px tall, colour + text for statuses, labels on all inputs, `tel:` links for driver phone.
