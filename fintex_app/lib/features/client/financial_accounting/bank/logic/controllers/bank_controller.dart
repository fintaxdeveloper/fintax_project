import 'package:get/get.dart';
import '../../models/bank_model.dart';
import '../../repositories/bank_repository.dart';

class BankController extends GetxController {
  final String clientId;
  final int month; // 1-12
  final int year;
  final BankRepository _repository;

  BankController({
    required this.clientId,
    required this.month,
    required this.year,
    BankRepository? repository,
  }) : _repository = repository ?? BankRepository();

  final RxBool isLoading = true.obs;
  final RxBool isUploading = false.obs;
  final RxBool isSubmitting = false.obs;
  final Rx<BankModel> data = BankModel.empty().obs;
  final RxList<BankMonthModel> accountMonths = <BankMonthModel>[].obs;
  final RxBool monthsLoading = false.obs;

  @override
  void onInit() {
    super.onInit();
    loadBankOverview();
  }

  Future<void> loadBankOverview() async {
    try {
      isLoading.value = true;
      data.value = await _repository.fetchBankOverview(clientId, month: month, year: year);
    } finally {
      isLoading.value = false;
    }
  }

  /// [silent]: refresh the data without replacing the whole list by a spinner
  /// (keeps the opened month, scroll position and typed answers on screen).
  Future<void> loadAccountMonths(BankAccountSlotModel account, {bool silent = false}) async {
    try {
      if (!silent) monthsLoading.value = true;
      final key = account.id ?? account.last4;
      final list = await _repository.fetchAccountMonths(clientId: clientId, accountKey: key);
      accountMonths.assignAll(list);
    } finally {
      if (!silent) monthsLoading.value = false;
    }
  }

  /// "Send to tax office" for this month (with the optional note).
  Future<bool> submitMonth(String? note) async {
    try {
      isSubmitting.value = true;
      final ok = await _repository.submitMonth(clientId: clientId, month: month, year: year, note: note);
      if (ok) await loadBankOverview();
      return ok;
    } finally {
      isSubmitting.value = false;
    }
  }

  Future<String> classifyFile(List<int> bytes, String filename) {
    return _repository.classifyUpload(bytes, filename);
  }

  String? get lastUploadedDocumentId => _repository.lastUploadedDocumentId;
  BankUploadResult? get lastUploadResult => _repository.lastUploadResult;

  Future<bool> uploadClassified({
    required List<int> bytes,
    required String filename,
    required String type,
    required BankAccountSlotModel account,
    required int month,
    required int year,
    String? notes,
  }) async {
    try {
      isUploading.value = true;
      final ok = await _repository.uploadClassifiedFile(
        clientId: clientId,
        bytes: bytes,
        filename: filename,
        type: type,
        accountLast4: account.last4,
        month: month,
        year: year,
        notes: notes,
      );
      if (ok) {
        await Future.wait([
          loadBankOverview(),
          loadAccountMonths(account, silent: true),
        ]);
      }
      return ok;
    } finally {
      isUploading.value = false;
    }
  }

  Future<bool> submitAnswer({
    required BankAccountSlotModel account,
    required String monthKey,
    required String entryId,
    required String answer,
  }) async {
    final res = await _repository.answerOpenItem(
      clientId: clientId,
      accountId: account.id,
      last4: account.last4,
      monthKey: monthKey,
      entryId: entryId,
      answer: answer,
    );
    if (res['ok'] == true) {
      await loadAccountMonths(account, silent: true);
      return true;
    }
    return false;
  }
}
