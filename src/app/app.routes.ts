import type { Route } from '@angular/router';
import { adminGuard } from './core/auth/admin.guard';
import { unsavedChangesGuard } from './core/navigation/unsaved-changes';
import type { TranslationKey } from './i18n/translations';
import { appointmentsGuard } from './pages/appointments/appointments.guard';
import { loginGuard } from './pages/login/login.guard';
import { NAV_SECTIONS } from './shell/nav-sections';

/** `title` is a dictionary key: `PageTitleStrategy` words it in the title of the browser tab. */
type PageRoute = Route & { title?: TranslationKey; children?: PageRoute[] };

/**
 * A card with edit forms. `always`, because by default the guard of a card does not run between its
 * tabs, whose routes are the card's children.
 */
const EDITED_CARD = {
  canDeactivate: [unsavedChangesGuard],
  runGuardsAndResolvers: 'always',
} satisfies Route;

export const routes: PageRoute[] = [
  {
    path: 'login',
    title: 'login.title',
    canActivate: [loginGuard],
    loadComponent: () => import('./pages/login/login.page').then((m) => m.LoginPage),
  },
  {
    path: '',
    canActivate: [adminGuard],
    loadComponent: () => import('./shell/shell').then((m) => m.Shell),
    children: [
      { path: '', pathMatch: 'full', redirectTo: NAV_SECTIONS[0].path },
      // The landing screen: `NAV_SECTIONS[0]` is what an empty address redirects to.
      {
        path: 'dashboard',
        title: 'nav.dashboard',
        loadComponent: () => import('./pages/dashboard/dashboard.page').then((m) => m.DashboardPage),
      },
      {
        path: 'salons',
        title: 'nav.salons',
        loadComponent: () => import('./pages/salons/salons.page').then((m) => m.SalonsPage),
      },
      // Before the salon card: its own tab routes end in a wildcard that would swallow this path.
      {
        ...EDITED_CARD,
        path: 'salons/:salonId/masters/:masterId',
        title: 'nav.salons',
        loadComponent: () =>
          import('./pages/salon-master-card/salon-master-card.page').then((m) => m.SalonMasterCardPage),
        loadChildren: () =>
          import('./pages/salon-master-card/salon-master-card').then((m) => m.SALON_MASTER_CARD_ROUTES),
      },
      {
        ...EDITED_CARD,
        path: 'salons/:salonId',
        title: 'nav.salons',
        loadComponent: () => import('./pages/salon-card/salon-card.page').then((m) => m.SalonCardPage),
        loadChildren: () => import('./pages/salon-card/salon-card').then((m) => m.SALON_CARD_ROUTES),
      },
      {
        path: 'independent-masters',
        title: 'nav.independentMasters',
        loadComponent: () => import('./pages/masters/masters.page').then((m) => m.MastersPage),
      },
      {
        ...EDITED_CARD,
        path: 'independent-masters/:masterId',
        title: 'nav.independentMasters',
        loadComponent: () => import('./pages/master-card/master-card.page').then((m) => m.MasterCardPage),
        loadChildren: () => import('./pages/master-card/master-card').then((m) => m.MASTER_CARD_ROUTES),
      },
      {
        path: 'clients',
        title: 'nav.clients',
        loadComponent: () => import('./pages/clients/clients.page').then((m) => m.ClientsPage),
      },
      {
        path: 'clients/:clientId',
        title: 'nav.clients',
        loadComponent: () => import('./pages/client-card/client-card.page').then((m) => m.ClientCardPage),
        loadChildren: () => import('./pages/client-card/client-card').then((m) => m.CLIENT_CARD_ROUTES),
      },
      {
        path: 'appointments',
        title: 'nav.appointments',
        canActivate: [appointmentsGuard],
        // Also while the page is open: that is when its link in the menu is pressed again.
        runGuardsAndResolvers: 'pathParamsOrQueryParamsChange',
        loadComponent: () => import('./pages/appointments/appointments.page').then((m) => m.AppointmentsPage),
      },
      {
        path: 'reviews',
        title: 'nav.reviews',
        loadComponent: () => import('./pages/reviews/reviews.page').then((m) => m.ReviewsPage),
      },
      {
        path: 'audit-log',
        title: 'nav.auditLog',
        loadComponent: () => import('./pages/audit-log/audit-log.page').then((m) => m.AuditLogPage),
      },
      {
        path: 'activity-log',
        title: 'nav.activityLog',
        loadComponent: () => import('./pages/activity-log/activity-log.page').then((m) => m.ActivityLogPage),
      },
      {
        path: 'settings',
        title: 'nav.settings',
        loadComponent: () => import('./pages/settings/settings.page').then((m) => m.SettingsPage),
      },
    ],
  },
  { path: '**', redirectTo: '' },
];
