import 'package:get/get.dart';
import '../../models/financial_accounting_model.dart';
import '../../repositories/financial_accounting_repository.dart';

class FinancialAccountingController extends GetxController {
  final String clientId;
  final FinancialAccountingRepository _repository;

  FinancialAccountingController({
    required this.clientId,
    FinancialAccountingRepository? repository,
  }) : _repository = repository ?? FinancialAccountingRepository();

  final RxBool isLoading = true.obs;
  final RxString errorMessage = ''.obs;
  final Rx<FinancialAccountingModel> data = FinancialAccountingModel.empty().obs;

  @override
  void onInit() {
    super.onInit();
    loadOverview();
  }

  Future<void> loadOverview() async {
    try {
      isLoading.value = true;
      errorMessage.value = '';
      data.value = await _repository.fetchOverview(clientId);
    } catch (e) {
      errorMessage.value = e.toString();
    } finally {
      isLoading.value = false;
    }
  }
}
