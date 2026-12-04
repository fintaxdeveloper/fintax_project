import '../../../../models/document_item.dart';

class FinancialAccountingModel {
  final int bankAccountsCount;
  final int cashEntriesCount;
  final int documentsCount;
  final List<DocumentItem> documents;

  const FinancialAccountingModel({
    required this.bankAccountsCount,
    required this.cashEntriesCount,
    required this.documentsCount,
    required this.documents,
  });

  factory FinancialAccountingModel.empty() => const FinancialAccountingModel(
        bankAccountsCount: 0,
        cashEntriesCount: 0,
        documentsCount: 0,
        documents: [],
      );
}
