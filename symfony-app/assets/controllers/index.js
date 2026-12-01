import { Application } from '@hotwired/stimulus';
import BudgetController from './budget_controller';
import PdfController from './pdf_controller';

const app = Application.start();
app.register('budget', BudgetController);
app.register('pdf', PdfController);
