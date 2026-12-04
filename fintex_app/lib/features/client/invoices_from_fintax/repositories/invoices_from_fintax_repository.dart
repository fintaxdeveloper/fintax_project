import '../../../../services/api_service.dart';
import '../models/invoices_from_fintax_model.dart';

class InvoicesFromFintaxRepository {
  Future<InvoicesFromFintaxModel> fetchSummary(String clientId) async {
    final summary = await ApiService.getFinTaxInvoices(clientId: clientId);
    if (summary == null) return InvoicesFromFintaxModel.empty();
    return InvoicesFromFintaxModel(
      totalCount: summary.invoices.length,
      openCount: summary.countOpen + summary.countOverdue + summary.countReminder,
      openAmount: summary.stillToPay,
    );
  }
}
