import '../../../../models/document_item.dart';
import '../../../../services/api_service.dart';
import '../models/financial_accounting_model.dart';

class FinancialAccountingRepository {
  Future<FinancialAccountingModel> fetchOverview(String clientId) async {
    final results = await Future.wait([
      ApiService.fetchBankAccounts(clientId: clientId),
      ApiService.fetchCashEntries(clientId: clientId),
      ApiService.fetchClientDocuments(clientId: clientId),
    ]);

    final banks = results[0] as List<Map<String, dynamic>>;
    final cash = results[1] as List<Map<String, dynamic>>;
    final docs = (results[2] as List<DocumentItem>)
        .where((d) => d.category == '01_FiBu' || d.category.isEmpty)
        .toList();

    return FinancialAccountingModel(
      bankAccountsCount: banks.length,
      cashEntriesCount: cash.length,
      documentsCount: docs.length,
      documents: docs,
    );
  }
}
