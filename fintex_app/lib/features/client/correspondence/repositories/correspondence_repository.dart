import '../../../../services/api_service.dart';
import '../models/correspondence_model.dart';

class CorrespondenceRepository {
  Future<List<CorrespondenceModel>> fetchLetters(String clientId) async {
    final raw = await ApiService.fetchCorrespondence(clientId: clientId);
    return raw.map(CorrespondenceModel.fromMap).toList();
  }

  Future<bool> markAsPaid(String letterId) async {
    final res = await ApiService.markCorrespondencePaid(letterId);
    return res['ok'] == true || res['success'] == true;
  }
}
