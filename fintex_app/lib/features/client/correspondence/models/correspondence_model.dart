class CorrespondenceModel {
  final String id;
  final String sender;
  final String subject;
  final String status;
  final String date;
  final bool isPaid;

  const CorrespondenceModel({
    required this.id,
    required this.sender,
    required this.subject,
    required this.status,
    required this.date,
    this.isPaid = false,
  });

  factory CorrespondenceModel.fromMap(Map<String, dynamic> map) {
    return CorrespondenceModel(
      id: (map['id'] ?? '').toString(),
      sender: (map['sender'] ?? map['from'] ?? 'Authority').toString(),
      subject: (map['subject'] ?? map['title'] ?? map['original_filename'] ?? 'Letter').toString(),
      status: (map['status'] ?? 'OPEN').toString(),
      date: (map['created_at'] ?? map['date'] ?? '').toString(),
      isPaid: map['is_paid'] == true,
    );
  }
}
