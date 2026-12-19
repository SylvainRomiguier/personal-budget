import { createRouter, createWebHistory } from 'vue-router';
import DashboardView from './views/DashboardView.vue';
import BudgetView from './views/BudgetView.vue';
import AccountsView from './views/AccountsView.vue';
import RegisterView from './views/RegisterView.vue';
import ReportView from './views/ReportView.vue';

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'dashboard', component: DashboardView, meta: { label: 'Tableau de bord' } },
    { path: '/budget', name: 'budget', component: BudgetView, meta: { label: 'Budget mensuel' } },
    { path: '/comptes', name: 'accounts', component: AccountsView, meta: { label: 'Comptes & enveloppes' } },
    { path: '/compte/:id', name: 'register', component: RegisterView, meta: { label: 'Registre' } },
    { path: '/rapport', name: 'report', component: ReportView, meta: { label: 'Rapport' } },
    // Les anciennes routes /saisie et /transactions sont supprimées (SPEC C1) : redirection douce.
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
});