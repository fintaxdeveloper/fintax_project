import 'package:get/get.dart';
import '../../models/correspondence_model.dart';
import '../../repositories/correspondence_repository.dart';

class CorrespondenceController extends GetxController {
  final String clientId;
  final CorrespondenceRepository _repository;

  CorrespondenceController({
    required this.clientId,
    CorrespondenceRepository? repository,
  }) : _repository = repository ?? CorrespondenceRepository();

  final RxBool isLoading = true.obs;
  final RxString errorMessage = ''.obs;
  final RxList<CorrespondenceModel> letters = <CorrespondenceModel>[].obs;

  @override
  void onInit() {
    super.onInit();
    loadLetters();
  }

  Future<void> loadLetters() async {
    try {
      isLoading.value = true;
      errorMessage.value = '';
      letters.assignAll(await _repository.fetchLetters(clientId));
    } catch (e) {
      errorMessage.value = e.toString();
    } finally {
      isLoading.value = false;
    }
  }
}
