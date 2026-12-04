import '../../../../../services/api_service.dart';
import '../models/cash_model.dart';

class CashRepository {
  Future<CashModel> fetchCashOverview({
    required String clientId,
    required int month,
    required int year,
  }) async {
    final results = await Future.wait([
      ApiService.fetchCashMonthSummary(clientId: clientId, month: month, year: year),
      ApiService.fetchCashEntries(clientId: clientId, month: month, year: year),
    ]);
    final summary = results[0] as Map<String, dynamic>?;
    final entries = results[1] as List<Map<String, dynamic>>;

    return CashModel(
      month: month,
      year: year,
      closingBalance: (summary?['closingBalance'] as num?)?.toDouble() ?? 0.0,
      entriesCount: entries.length,
      hasNegativeCash: summary?['hasNegativeCash'] == true,
    );
  }
}
