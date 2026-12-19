import '../../../../../services/api_service.dart';
import '../../../documents/models/folder_config.dart';
import '../models/bank_model.dart';

/// What the server said about one uploaded bank file (shown to the client after the upload).
class BankUploadResult {
  final bool ok; // server accepted the file (also true for a duplicate copy)
  final bool duplicate; // same file / same receipt already uploaded before
  final String? documentId;
  final String? error;
  final int? savedYear; // month the file was filed under (taken from the document itself)
  final int? savedMonth;
  final int? duplicateYear; // where the original copy is
  final int? duplicateMonth;
  final String? serverMessage;

  const BankUploadResult({
    required this.ok,
    this.duplicate = false,
    this.documentId,
    this.error,
    this.savedYear,
    this.savedMonth,
    this.duplicateYear,
    this.duplicateMonth,
    this.serverMessage,
  });

  static int? _int(dynamic v) {
    if (v == null) return null;
    if (v is int) return v;
    return int.tryParse(v.toString());
  }

  factory BankUploadResult.fromUploadResponse(Map<String, dynamic> res) {
    final data = res['data'];
    final body = data is Map ? data : const {};
    final doc = body['document'] is Map ? body['document'] as Map : const {};
    final ed = doc['extracted_data'] is Map ? doc['extracted_data'] as Map : const {};
    final dupOf = body['duplicate_of'] is Map ? body['duplicate_of'] as Map : const {};
    final ok = res['success'] == true;
    final duplicate = ok && (body['is_duplicate'] == true || doc['is_duplicate'] == true);
    final err = res['error'];
    return BankUploadResult(
      ok: ok,
      duplicate: duplicate,
      documentId: doc['id']?.toString(),
      error: ok ? null : (err == null || err.toString().isEmpty ? null : err.toString()),
      savedYear: _int(ed['target_year']),
      savedMonth: _int(ed['target_month']),
      duplicateYear: _int(dupOf['year']),
      duplicateMonth: _int(dupOf['month']),
      serverMessage: body['message']?.toString(),
    );
  }
}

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
  BankUploadResult? lastUploadResult;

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
    lastUploadResult = null;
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
    final result = BankUploadResult.fromUploadResponse(res);
    lastUploadResult = result;
    if (result.ok) {
      // a duplicate copy is hidden in the month view, so it is never linked as an answer
      lastUploadedDocumentId = result.duplicate ? null : result.documentId;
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
