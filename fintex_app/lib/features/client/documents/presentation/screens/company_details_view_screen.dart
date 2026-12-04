import 'package:flutter/material.dart';
import '../../../../../core/theme/app_colors.dart';
import '../../../../../localization.dart';
import '../../../../../models/company_master_data.dart';
import '../../../../../services/api_service.dart';
import '../../../../admin/company_details/models/admin_company_detail_model.dart';
import '../../../authentication/models/user_model.dart';

class CompanyDetailsViewScreen extends StatefulWidget {
  final UserModel user;
  final CompanyMasterData? initialData;

  const CompanyDetailsViewScreen({
    super.key,
    required this.user,
    this.initialData,
  });

  @override
  State<CompanyDetailsViewScreen> createState() =>
      _CompanyDetailsViewScreenState();
}

class _CompanyDetailsViewScreenState extends State<CompanyDetailsViewScreen> {
  CompanyMasterData? _data;
  AdminCompanyDetailItem? _adminStatusItem;
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _data = widget.initialData;
    _loading = widget.initialData == null;
    _refresh();
  }

  Future<void> _refresh() async {
    final results = await Future.wait([
      ApiService.fetchCompanyMasterData(clientId: widget.user.id),
      ApiService.getAdminCompanyDetails(status: 'all', clientId: widget.user.id),
    ]);
    final remote = results[0] as CompanyMasterData?;
    final adminList = results[1] as List<AdminCompanyDetailItem>?;
    if (!mounted) return;
    setState(() {
      if (remote != null) {
        _data = remote;
      } else {
        _data ??= CompanyMasterData.empty(
          widget.user.id,
          defaultCompanyName: widget.user.companyName ?? widget.user.name,
        );
      }
      _adminStatusItem = (adminList != null && adminList.isNotEmpty) ? adminList.first : null;
      _loading = false;
    });
  }

  String _sourceTag(String? source, bool isDe) {
    switch (source) {
      case 'document':
        return isDe ? 'aus Dokument' : 'from document';
      case 'fintax':
        return isDe ? 'von FinTax' : 'by FinTax';
      default:
        return isDe ? 'von Ihnen' : 'by you';
    }
  }

  @override
  Widget build(BuildContext context) {  
    return ValueListenableBuilder<String>(
      valueListenable: AppTranslations.languageNotifier,
      builder: (context, lang, _) {
        final isDe = lang == 'de';
        final data = _data ??
            CompanyMasterData.empty(
              widget.user.id,
              defaultCompanyName: widget.user.companyName ?? widget.user.name,
            );
        final isComplete = data.isComplete;
        final percent = data.progressPercent;
        final ringColor =
            isComplete ? const Color(0xFF10B981) : const Color(0xFFFACC15);

        final comp = data.items['company_info'];
        final bank = data.items['bank_account'];
        final taxId = data.items['shareholder_tax_ids'];
        final taxNo = data.items['tax_number'];
        final empNo = data.items['employer_number'];
        final bg = data.items['bg_insurance'];

        final companyName = (comp?.values['company_name'] ?? '').trim().isNotEmpty
            ? comp!.values['company_name']!
            : (widget.user.companyName ?? widget.user.name);

        return Scaffold(
          backgroundColor: AppColors.background,
          body: SafeArea(
            child: Column(
              children: [
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 12, 16, 16),
                  child: Row(
                    children: [
                      GestureDetector(
                        onTap: () => Navigator.pop(context),
                        child: Container(
                          width: 42,
                          height: 42,
                          decoration: BoxDecoration(
                            color: AppColors.surface,
                            borderRadius: BorderRadius.circular(13),
                            border: Border.all(color: AppColors.border),
                          ),
                          child: const Icon(
                            Icons.arrow_back_rounded,
                            color: AppColors.textPrimary,
                            size: 20,
                          ),
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Text(
                          isDe ? 'Firmendetails' : 'Company details',
                          style: const TextStyle(
                            color: AppColors.textPrimary,
                            fontSize: 20,
                            fontWeight: FontWeight.w900,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
                Expanded(
                  child: _loading
                      ? const Center(
                          child: CircularProgressIndicator(
                            color: AppColors.primary,
                          ),
                        )
                      : ListView(
                          physics: const BouncingScrollPhysics(),
                          padding: const EdgeInsets.fromLTRB(16, 0, 16, 28),
                          children: [
                            // Status Summary Banner with Circular Progress
                            Container(
                              padding: const EdgeInsets.all(18),
                              decoration: BoxDecoration(
                                color: const Color(0xFF0A2E2E),
                                borderRadius: BorderRadius.circular(22),
                                border: Border.all(
                                  color: ringColor.withValues(alpha: 0.7),
                                  width: 1.5,
                                ),
                              ),
                              child: Row(
                                children: [
                                  SizedBox(
                                    width: 68,
                                    height: 68,
                                    child: Stack(
                                      alignment: Alignment.center,
                                      children: [
                                        SizedBox(
                                          width: 64,
                                          height: 64,
                                          child: CircularProgressIndicator(
                                            value: data.progressFraction,
                                            strokeWidth: 6,
                                            strokeCap: StrokeCap.round,
                                            backgroundColor: ringColor
                                                .withValues(alpha: 0.2),
                                            valueColor:
                                                AlwaysStoppedAnimation<Color>(
                                              ringColor,
                                            ),
                                          ),
                                        ),
                                        Text(
                                          '$percent%',
                                          style: TextStyle(
                                            color: ringColor,
                                            fontSize: 15,
                                            fontWeight: FontWeight.w900,
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                  const SizedBox(width: 16),
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment:
                                          CrossAxisAlignment.start,
                                      children: [
                                        Text(
                                          companyName,
                                          style: const TextStyle(
                                            color: Colors.white,
                                            fontSize: 17,
                                            fontWeight: FontWeight.w900,
                                          ),
                                        ),
                                        const SizedBox(height: 4),
                                        Text(
                                          isComplete
                                              ? AppTranslations.translate(
                                                  'verified',
                                                )
                                              : AppTranslations.translate(
                                                  'incomplete',
                                                ),
                                          style: TextStyle(
                                            color: ringColor,
                                            fontSize: 13,
                                            fontWeight: FontWeight.w800,
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                ],
                              ),
                            ),
                            const SizedBox(height: 20),

                            if (_adminStatusItem != null) ...[
                              _buildAdminStatusBanner(_adminStatusItem!, isDe),
                              if (_adminStatusItem!.documents.isNotEmpty) ...[
                                const SizedBox(height: 12),
                                _buildClientDocumentsValidityCard(_adminStatusItem!.documents, isDe),
                              ],
                              const SizedBox(height: 18),
                            ],

                            Text(
                              isDe ? 'Unternehmensprofil' : 'Company profile',
                              style: const TextStyle(
                                color: AppColors.textPrimary,
                                fontSize: 18,
                                fontWeight: FontWeight.w900,
                              ),
                            ),
                            const SizedBox(height: 12),
                            _sectionCard([
                              _detailRow(
                                isDe ? 'Firmenname' : 'Company name',
                                companyName,
                                sourceTag: _sourceTag(comp?.source, isDe),
                              ),
                              _divider(),
                              _detailRow(
                                isDe ? 'Rechtsform' : 'Legal form',
                                data.legalForm,
                                sourceTag: _sourceTag('typed', isDe),
                              ),
                              _divider(),
                              _detailRow(
                                'Situation',
                                AppTranslations.translate(data.situation),
                                sourceTag: _sourceTag('typed', isDe),
                              ),
                              _divider(),
                              _detailRow(
                                isDe ? 'Adresse' : 'Address',
                                (comp?.values['address'] ?? '').isNotEmpty
                                    ? comp!.values['address']!
                                    : '—',
                                sourceTag: _sourceTag(comp?.source, isDe),
                              ),
                              _divider(),
                              _detailRow(
                                isDe ? 'Branche' : 'Industry',
                                (comp?.values['industry'] ?? '').isNotEmpty
                                    ? comp!.values['industry']!
                                    : '—',
                                sourceTag: _sourceTag(comp?.source, isDe),
                              ),
                              _divider(),
                              _detailRow(
                                isDe ? 'Mitarbeiter' : 'Employees',
                                data.hasEmployees
                                    ? (isDe ? 'Ja' : 'Yes')
                                    : (isDe ? 'Nein' : 'No'),
                                sourceTag: _sourceTag('typed', isDe),
                              ),
                            ]),

                            if (data.situation == 'existingSwitching') ...[
                              const SizedBox(height: 20),
                              Text(
                                AppTranslations.translate(
                                  'yourPreviousAdviser',
                                ),
                                style: const TextStyle(
                                  color: AppColors.textPrimary,
                                  fontSize: 18,
                                  fontWeight: FontWeight.w900,
                                ),
                              ),
                              const SizedBox(height: 12),
                              _sectionCard([
                                _detailRow(
                                  isDe ? 'Kanzlei' : 'Firm name',
                                  data.previousAdviser.firmName.isNotEmpty
                                      ? data.previousAdviser.firmName
                                      : '—',
                                  sourceTag: _sourceTag('typed', isDe),
                                ),
                                _divider(),
                                _detailRow(
                                  isDe ? 'Adresse' : 'Address',
                                  data.previousAdviser.address.isNotEmpty
                                      ? data.previousAdviser.address
                                      : '—',
                                ),
                                _divider(),
                                _detailRow(
                                  isDe ? 'Telefon' : 'Phone',
                                  data.previousAdviser.phone.isNotEmpty
                                      ? data.previousAdviser.phone
                                      : '—',
                                ),
                                _divider(),
                                _detailRow(
                                  'Email',
                                  data.previousAdviser.email.isNotEmpty
                                      ? data.previousAdviser.email
                                      : '—',
                                ),
                              ]),
                            ],

                            const SizedBox(height: 20),
                            Text(
                              isDe
                                  ? 'Steuern, Bank & Vollmacht'
                                  : 'Tax, Bank & Authorization',
                              style: const TextStyle(
                                color: AppColors.textPrimary,
                                fontSize: 18,
                                fontWeight: FontWeight.w900,
                              ),
                            ),
                            const SizedBox(height: 12),
                            _sectionCard([
                              _detailRow(
                                'IBAN',
                                (bank?.values['iban'] ?? '').isNotEmpty
                                    ? bank!.values['iban']!
                                    : '—',
                                sourceTag: bank?.completed == true
                                    ? _sourceTag(bank?.source, isDe)
                                    : null,
                              ),
                              _divider(),
                              _detailRow(
                                isDe ? 'Steuernummer' : 'Tax number',
                                (taxNo?.values['tax_number'] ?? '').isNotEmpty
                                    ? taxNo!.values['tax_number']!
                                    : '—',
                                sourceTag: taxNo?.completed == true
                                    ? _sourceTag(taxNo?.source, isDe)
                                    : null,
                              ),
                              _divider(),
                              _detailRow(
                                isDe ? 'Finanzamt' : 'Tax office',
                                (taxNo?.values['tax_office'] ?? '').isNotEmpty
                                    ? taxNo!.values['tax_office']!
                                    : '—',
                              ),
                              _divider(),
                              _detailRow(
                                isDe ? 'Steuer-ID' : 'Personal Tax ID',
                                (taxId?.values['tax_id'] ?? '').isNotEmpty
                                    ? taxId!.values['tax_id']!
                                    : '—',
                                sourceTag: taxId?.completed == true
                                    ? _sourceTag(taxId?.source, isDe)
                                    : null,
                              ),
                              if (data.hasEmployees) ...[
                                _divider(),
                                _detailRow(
                                  isDe ? 'Betriebsnummer' : 'Employer number',
                                  (empNo?.values['employer_number'] ?? '')
                                          .isNotEmpty
                                      ? empNo!.values['employer_number']!
                                      : '—',
                                ),
                                _divider(),
                                _detailRow(
                                  'BG',
                                  (bg?.values['bg_name'] ?? '').isNotEmpty
                                      ? bg!.values['bg_name']!
                                      : '—',
                                ),
                              ],
                              _divider(),
                              _detailRow(
                                isDe ? 'Vollmacht' : 'Power of attorney',
                                data.isItemCompleted('power_of_attorney')
                                    ? (isDe ? 'Unterschrieben ✓' : 'Signed ✓')
                                    : (isDe ? 'Ausstehend' : 'Pending'),
                              ),
                            ]),
                          ],
                        ),
                ),
              ],
            ),
          ),
        );
      },
    );
  }

  Widget _sectionCard(List<Widget> children) {
    return Container(
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(22),
        border: Border.all(color: AppColors.border),
      ),
      child: Column(children: children),
    );
  }

  Widget _divider() => const Divider(height: 22, color: AppColors.border);

  Widget _detailRow(String label, String value, {String? sourceTag}) {
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        Expanded(
          flex: 4,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                label,
                style: const TextStyle(
                  color: AppColors.textSecondary,
                  fontSize: 13,
                  fontWeight: FontWeight.w600,
                ),
              ),
              if (sourceTag != null) ...[
                const SizedBox(height: 3),
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 6,
                    vertical: 2,
                  ),
                  decoration: BoxDecoration(
                    color: AppColors.background,
                    borderRadius: BorderRadius.circular(5),
                  ),
                  child: Text(
                    sourceTag,
                    style: const TextStyle(
                      color: AppColors.textTertiary,
                      fontSize: 10,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
              ],
            ],
          ),
        ),
        const SizedBox(width: 12),
        Expanded(
          flex: 5,
          child: Text(
            value,
            textAlign: TextAlign.right,
            style: const TextStyle(
              color: AppColors.textPrimary,
              fontSize: 13.5,
              fontWeight: FontWeight.w800,
            ),
          ),
        ),
      ],
    );
  }

  Widget _buildAdminStatusBanner(AdminCompanyDetailItem item, bool isDe) {
    final isDone = item.status == 'done';
    final isQuery = item.status == 'query';
    final isInProgress = item.status == 'in_progress';

    final Color accent = isDone
        ? const Color(0xFF059669)
        : isQuery
            ? const Color(0xFF7C3AED)
            : isInProgress
                ? const Color(0xFF0284C7)
                : AppColors.primary;

    final Color bg = isDone
        ? const Color(0xFFECFDF5)
        : isQuery
            ? const Color(0xFFF5F3FF)
            : const Color(0xFFEFF6FF);

    final IconData icon = isDone
        ? Icons.verified_rounded
        : isQuery
            ? Icons.help_outline_rounded
            : isInProgress
                ? Icons.sync_rounded
                : Icons.send_rounded;

    final String heading = isDone
        ? (isDe ? 'FinTax Prüfung abgeschlossen' : 'FinTax Review Completed')
        : isQuery
            ? (isDe ? 'Rückfrage von FinTax' : 'Query from FinTax')
            : isInProgress
                ? (isDe ? 'In Bearbeitung bei FinTax' : 'In Progress at FinTax')
                : (isDe ? 'An FinTax übermittelt' : 'Sent to FinTax');

    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: accent.withValues(alpha: 0.3)),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            padding: const EdgeInsets.all(8),
            decoration: BoxDecoration(
              color: accent.withValues(alpha: 0.14),
              borderRadius: BorderRadius.circular(10),
            ),
            child: Icon(icon, color: accent, size: 20),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  heading,
                  style: TextStyle(
                    color: accent,
                    fontSize: 13.5,
                    fontWeight: FontWeight.w900,
                  ),
                ),
                const SizedBox(height: 3),
                Text(
                  isQuery && item.queryMessage.isNotEmpty
                      ? item.queryMessage
                      : item.clientAppStatusText,
                  style: TextStyle(
                    color: accent.withValues(alpha: 0.9),
                    fontSize: 12.5,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildClientDocumentsValidityCard(List<AdminAttachedDoc> docs, bool isDe) {
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: AppColors.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            isDe ? 'Dokumenten-Gültigkeit' : 'Document Validity',
            style: const TextStyle(
              color: AppColors.textPrimary,
              fontSize: 13.5,
              fontWeight: FontWeight.w900,
            ),
          ),
          const SizedBox(height: 10),
          ...docs.map((d) {
            final exp = d.expiryInfo;
            final isExpired = exp?.isExpired == true;
            final isSoon = exp?.isExpiringSoon == true;
            final hasExp = exp?.hasExpiry == true;
            final dateStr = (exp?.formattedDate?.isNotEmpty == true)
                ? exp!.formattedDate!
                : (exp?.expiryDate ?? '');
            final Color vBg = isExpired
                ? AppColors.redBox
                : isSoon
                    ? AppColors.orangeBox
                    : hasExp
                        ? AppColors.emeraldBox
                        : AppColors.background;
            final Color vFg = isExpired
                ? AppColors.error
                : isSoon
                    ? AppColors.orangeIcon
                    : hasExp
                        ? AppColors.emeraldIcon
                        : AppColors.textSecondary;
            final String vText = isExpired
                ? (isDe ? 'Abgelaufen $dateStr'.trim() : 'Expired $dateStr'.trim())
                : isSoon
                    ? (isDe ? 'Läuft bald ab ($dateStr)' : 'Expiring ($dateStr)')
                    : hasExp && dateStr.isNotEmpty
                        ? (isDe ? 'Gültig bis $dateStr' : 'Valid until $dateStr')
                        : (isDe ? 'Dauergültig' : 'Permanent');

            return Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: Row(
                children: [
                  const Icon(Icons.insert_drive_file_outlined, size: 16, color: AppColors.indigoIcon),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      d.filename,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        color: AppColors.textPrimary,
                        fontSize: 12.5,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                    decoration: BoxDecoration(
                      color: vBg,
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: Text(
                      vText,
                      style: TextStyle(
                        color: vFg,
                        fontSize: 10.5,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                  ),
                ],
              ),
            );
          }),
        ],
      ),
    );
  }
}
