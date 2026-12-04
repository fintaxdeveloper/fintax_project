import 'package:get/get.dart';
import '../../models/invoices_from_fintax_model.dart';
import '../../repositories/invoices_from_fintax_repository.dart';

class InvoicesFromFintaxController extends GetxController {
  final String clientId;
  final InvoicesFromFintaxRepository _repository;

  InvoicesFromFintaxController({
    required this.clientId,
    InvoicesFromFintaxRepository? repository,
  }) : _repository = repository ?? InvoicesFromFintaxRepository();

  final RxBool isLoading = true.obs;
  final Rx<InvoicesFromFintaxModel> data = InvoicesFromFintaxModel.empty().obs;

  @override
  void onInit() {
    super.onInit();
    loadInvoices();
  }

  Future<void> loadInvoices() async {
    try {
      isLoading.value = true;
      data.value = await _repository.fetchSummary(clientId);
    } finally {
      isLoading.value = false;
    }
  }
}
