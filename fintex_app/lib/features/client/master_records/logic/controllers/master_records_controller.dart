import 'package:get/get.dart';
import '../../models/master_records_model.dart';
import '../../repositories/master_records_repository.dart';

class MasterRecordsController extends GetxController {
  final String clientId;
  final MasterRecordsRepository _repository;

  MasterRecordsController({
    required this.clientId,
    MasterRecordsRepository? repository,
  }) : _repository = repository ?? MasterRecordsRepository();

  final RxBool isLoading = true.obs;
  final Rx<MasterRecordsModel> data = MasterRecordsModel.empty().obs;

  @override
  void onInit() {
    super.onInit();
    loadMasterRecords();
  }

  Future<void> loadMasterRecords() async {
    try {
      isLoading.value = true;
      data.value = await _repository.fetchMasterRecords(clientId);
    } finally {
      isLoading.value = false;
    }
  }
}
