import '../../../../../services/api_service.dart';
import '../../../documents/models/folder_config.dart';
import '../models/bank_model.dart';

class BankRepository {
  /// Overview for one month from the server (real saved accounts, statements and receipts – no demo data).
  Future<BankModel> fetchBankOverview(String clientId, {required int month, required int year}) async {
    final raw = await ApiService.fetchBankOverview(clientId: clientId, month: month, year: year);
    if (raw == null) return BankModel.empty();
    return BankModel.fromOverview(raw);
  }

  Future<bool> submitMonth({
    required String clientId,
    required int month,
    required int year,
    String? note,
  }) {
    return ApiService.submitBankMonth(clientId: clientId, month: month, year: year, note: note);
  }

  Future<List<BankMonthModel>> fetchAccountMonths({
    required String clientId,
    required String accountKey,
  }) async {
    final raw = await ApiService.getBankAccountMonths(clientId: clientId, accountKey: accountKey);
    return raw.map(BankMonthModel.fromMap).toList();
  }

  Future<String> classifyUpload(List<int> bytes, String filename) {
    return ApiService.classifyBankUpload(bytes: bytes, filename: filename);
  }

  String? lastUploadedDocumentId;

  Future<bool> uploadClassifiedFile({
    required String clientId,
    required List<int> bytes,
    required String filename,
    required String type, // 'statement' | 'receipt'
    required String accountLast4,
    required int month, // 1-12
    required int year,
    String? notes,
  }) async {
    lastUploadedDocumentId = null;
    final mm = month.toString().padLeft(2, '0');
    final subType = type == 'statement' ? 'Kontoauszug' : 'Bankbelege';
    final cleanName = type == 'statement'
        ? (filename.toLowerCase().contains('kontoauszug')
            ? filename
            : '1200-Bank-$mm Kontoauszug ($accountLast4)_$filename')
        : (filename.toLowerCase().contains('bankbeleg')
            ? filename
            : '$mm${year}_Bankbelege_$filename');

    final res = await ApiService.uploadDocument(
      filename: cleanName,
      category: FolderConfig.financialAccounting.categoryKey,
      clientId: clientId,
      bytes: bytes,
      notes: notes,
      subTypes: [subType],
      year: year,
      month: month,
    );
    if (res['success'] == true) {
      final doc = res['document'];
      final rawId = (doc is Map ? doc['id'] : null) ?? res['document_id'] ?? res['id'];
      lastUploadedDocumentId = rawId?.toString();
      return true;
    }
    return false;
  }

  Future<Map<String, dynamic>> answerOpenItem({
    required String clientId,
    String? accountId,
    String? last4,
    required String monthKey,
    required String entryId,
    required String answer,
  }) {
    return ApiService.answerBankOpenItem(
      clientId: clientId,
      accountId: accountId,
      last4: last4,
      monthKey: monthKey,
      entryId: entryId,
      answer: answer,
    );
  }
}
