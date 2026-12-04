import 'package:get/get.dart';
import '../../models/cash_model.dart';
import '../../repositories/cash_repository.dart';

class CashController extends GetxController {
  final String clientId;
  final int month;
  final int year;
  final CashRepository _repository;

  CashController({
    required this.clientId,
    required this.month,
    required this.year,
    CashRepository? repository,
  }) : _repository = repository ?? CashRepository();

  final RxBool isLoading = true.obs;
  final Rx<CashModel> data = CashModel.empty().obs;

  @override
  void onInit() {
    super.onInit();
    loadCashOverview();
  }

  Future<void> loadCashOverview() async {
    try {
      isLoading.value = true;
      data.value = await _repository.fetchCashOverview(
        clientId: clientId,
        month: month,
        year: year,
      );
    } finally {
      isLoading.value = false;
    }
  }
}
