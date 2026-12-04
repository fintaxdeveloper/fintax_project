import 'package:get/get.dart';
import '../../models/contracts_model.dart';
import '../../repositories/contracts_repository.dart';

class ContractsController extends GetxController {
  final String clientId;
  final ContractsRepository _repository;

  ContractsController({
    required this.clientId,
    ContractsRepository? repository,
  }) : _repository = repository ?? ContractsRepository();

  final RxBool isLoading = true.obs;
  final Rx<ContractsModel> data = ContractsModel.empty().obs;

  @override
  void onInit() {
    super.onInit();
    loadContracts();
  }

  Future<void> loadContracts() async {
    try {
      isLoading.value = true;
      data.value = await _repository.fetchSummary(clientId);
    } finally {
      isLoading.value = false;
    }
  }
}
