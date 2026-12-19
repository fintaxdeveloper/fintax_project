import 'package:flutter/material.dart';

import '../../../../../core/theme/app_colors.dart';
import '../../../../../core/widgets/app_snackbar.dart';
import '../../../../../localization.dart';
import '../../../../../services/api_service.dart';
import '../../../../client/authentication/models/user_model.dart';
import '../../../models/client_dossier_model.dart';
import '../widgets/admin_home_header.dart';
import '../widgets/admin_clients_card.dart';
import '../widgets/admin_home_container_widget.dart';
import 'admin_client_detail_screen.dart';

class AdminHomeScreen extends StatefulWidget {
  final UserModel? user;
  const AdminHomeScreen({super.key, this.user});

  @override
  State<AdminHomeScreen> createState() => _AdminHomeScreenState();
}

class _AdminHomeScreenState extends State<AdminHomeScreen> {
  late ClientOverviewSummary _overview;
  String _searchQuery = '';
  String _activeFilter = 'all';

  @override
  void initState() {
    super.initState();
    _overview = ClientOverviewSummary.fallbackSeed();
    _fetchClientOverview();
  }

  Future<void> _fetchClientOverview() async {
    try {
      final live = await ApiService.getAdminClientOverview(
        filter: 'all',
      );
      if (mounted && live != null) {
        setState(() {
          _overview = live;
        });
      }
    } catch (_) {}
  }

  List<ClientDossierModel> get _filteredClients {
    final q = _searchQuery.trim().toLowerCase();
    return _overview.clients.where((c) {
      if (_activeFilter == 'complete' && c.progress != 100) return false;
      if (_activeFilter == 'in_progress' && (c.progress <= 0 || c.progress >= 100)) {
        return false;
      }
      if (_activeFilter == 'open' && c.progress != 0) return false;

      if (q.isEmpty) return true;
      return c.name.toLowerCase().contains(q) ||
          c.clientNumber.toLowerCase().contains(q) ||
          c.taxNumber.toLowerCase().contains(q) ||
          c.taxOffice.toLowerCase().contains(q);
    }).toList();
  }

  Future<void> _openClientDetail(
    ClientDossierModel dossier, {
    required bool isDe,
    String? highlightKey,
  }) async {
    await Navigator.push(
      context,
      MaterialPageRoute(
        builder: (_) => AdminClientDetailScreen(
          client: dossier.toAdminClientItem(),
          isDe: isDe,
          initialDossier: dossier,
          highlightFieldKey: highlightKey,
        ),
      ),
    );
    _fetchClientOverview();
  }

  Future<void> _handleReactivate(ClientDossierModel dossier, bool isDe) async {
    final res = await ApiService.setAdminClientArchive(dossier.clientId, false);
    if (!mounted) return;
    if (res['ok'] == true) {
      AppSnackbar.success(
        context,
        isDe
            ? '${dossier.name} wurde reaktiviert'
            : '${dossier.name} reactivated',
      );
      _fetchClientOverview();
    } else {
      AppSnackbar.error(
        context,
        res['error']?.toString() ?? AppSnackbar.tr('Error', 'Fehler'),
      );
    }
  }

  void _showNewClientDialog(bool isDe) {
    final nameCtrl = TextEditingController();
    final noCtrl = TextEditingController();
    final taxOfficeCtrl = TextEditingController();
    final streetCtrl = TextEditingController();
    final zipCityCtrl = TextEditingController();
    String legalForm = 'GmbH';
    bool saving = false;

    showDialog(
      context: context,
      builder: (ctx) {
        return StatefulBuilder(
          builder: (ctx, setModalState) {
            return AlertDialog(
              backgroundColor: AppColors.surface,
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
              title: Text(
                isDe ? '+ Neuer Mandant' : '+ New client',
                style: const TextStyle(
                  color: AppColors.textPrimary,
                  fontSize: 17,
                  fontWeight: FontWeight.w900,
                ),
              ),
              content: SingleChildScrollView(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    _dialogField(
                      controller: nameCtrl,
                      label: isDe ? 'Mandantenname *' : 'Client name *',
                      hint: 'e.g. Muster GmbH',
                    ),
                    const SizedBox(height: 10),
                    _dialogField(
                      controller: noCtrl,
                      label: isDe ? 'Mandantennummer *' : 'Client no. *',
                      hint: 'e.g. 757',
                    ),
                    const SizedBox(height: 10),
                    DropdownButtonFormField<String>(
                      initialValue: legalForm,
                      decoration: InputDecoration(
                        labelText: isDe ? 'Rechtsform' : 'Legal form',
                        isDense: true,
                        filled: true,
                        fillColor: AppColors.background,
                        border: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(12),
                        ),
                      ),
                      items: const ['GmbH', 'UG', 'EU', 'GbR', 'AG']
                          .map((f) => DropdownMenuItem(value: f, child: Text(f)))
                          .toList(),
                      onChanged: (v) {
                        if (v != null) setModalState(() => legalForm = v);
                      },
                    ),
                    const SizedBox(height: 10),
                    _dialogField(
                      controller: taxOfficeCtrl,
                      label: isDe ? 'Finanzamt' : 'Tax office',
                      hint: 'e.g. Hanau',
                    ),
                    const SizedBox(height: 10),
                    _dialogField(
                      controller: streetCtrl,
                      label: isDe ? 'Straße' : 'Street',
                      hint: 'Hauptstraße 1',
                    ),
                    const SizedBox(height: 10),
                    _dialogField(
                      controller: zipCityCtrl,
                      label: isDe ? 'PLZ & Ort' : 'ZIP & City',
                      hint: '63450 Hanau',
                    ),
                  ],
                ),
              ),
              actions: [
                TextButton(
                  onPressed: saving ? null : () => Navigator.pop(ctx),
                  child: Text(isDe ? 'Abbrechen' : 'Cancel'),
                ),
                ElevatedButton(
                  onPressed: saving
                      ? null
                      : () async {
                          final name = nameCtrl.text.trim();
                          final cNo = noCtrl.text.trim();
                          if (name.isEmpty || cNo.isEmpty) {
                            AppSnackbar.error(
                              context,
                              isDe
                                  ? 'Name und Mandantennr. sind Pflichtfelder.'
                                  : 'Name and client number are required.',
                            );
                            return;
                          }
                          setModalState(() => saving = true);
                          final res = await ApiService.createAdminNewClient({
                            'name': name,
                            'client_number': cNo,
                            'legal_form': legalForm,
                            'tax_office': taxOfficeCtrl.text.trim(),
                            'street': streetCtrl.text.trim(),
                            'zip_city': zipCityCtrl.text.trim(),
                          });
                          if (!ctx.mounted) return;
                          if (res['ok'] == true) {
                            Navigator.pop(ctx);
                            if (mounted) {
                              AppSnackbar.success(
                                context,
                                isDe
                                    ? 'Mandant & Vault-Ordner angelegt!'
                                    : 'Client & Vault folder created!',
                              );
                              _fetchClientOverview();
                            }
                          } else {
                            setModalState(() => saving = false);
                            if (mounted) {
                              AppSnackbar.error(
                                context,
                                res['error']?.toString() ?? AppSnackbar.tr('Create failed', 'Anlegen fehlgeschlagen'),
                              );
                            }
                          }
                        },
                  style: ElevatedButton.styleFrom(
                    backgroundColor: const Color(0xFF10B981),
                    foregroundColor: Colors.white,
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                  ),
                  child: Text(isDe ? 'Anlegen' : 'Create'),
                ),
              ],
            );
          },
        );
      },
    );
  }

  Widget _dialogField({
    required TextEditingController controller,
    required String label,
    required String hint,
  }) {
    return TextField(
      controller: controller,
      style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600),
      decoration: InputDecoration(
        labelText: label,
        hintText: hint,
        isDense: true,
        filled: true,
        fillColor: AppColors.background,
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: const BorderSide(color: AppColors.border),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return ValueListenableBuilder<String>(
      valueListenable: AppTranslations.languageNotifier,
      builder: (context, lang, _) {
        final isDe = lang == 'de';
        final kf = _overview.keyFigures;

        return Scaffold(
          backgroundColor: AppColors.background,
          body: SafeArea(
            child: RefreshIndicator(
              onRefresh: _fetchClientOverview,
              child: SingleChildScrollView(
                physics: const AlwaysScrollableScrollPhysics(
                  parent: BouncingScrollPhysics(),
                ),
                child: Column(
                  children: [
                    // 1. Modular Header
                    const AdminHomeHeader(),

                    // Logo Banner below header with slow animated border
                    Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                      child: _AnimatedLogoContainer(
                        child: Container(
                          width: double.infinity,
                          alignment: Alignment.center,
                          padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 12),
                          decoration: BoxDecoration(
                            color: AppColors.surface,
                            borderRadius: BorderRadius.circular(16),
                            boxShadow: const [
                              BoxShadow(color: Color(0x060A4B4E), blurRadius: 8, offset: Offset(0, 2)),
                            ],
                          ),
                          child: ClipRRect(
                            borderRadius: BorderRadius.circular(10),
                            child: Image.asset(
                              'assets/images/fintax_logo.png',
                              width: 220,
                              height: 40,
                              fit: BoxFit.fill,
                            ),
                          ),
                        ),
                      ),
                    ),

                    // 2. Key Figures Container (Active / Complete / In progress / Open + Overdue To-dos pill)
                    Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
                      child: Container(
                        padding: const EdgeInsets.all(12),
                        decoration: BoxDecoration(
                          gradient: const LinearGradient(
                            begin: Alignment.topLeft,
                            end: Alignment.bottomRight,
                            colors: [
                              Colors.white,
                              Color(0xFFF8FAFC),
                            ],
                          ),
                          borderRadius: BorderRadius.circular(20),
                          border: Border.all(color: AppColors.border, width: 1.2),
                          boxShadow: const [
                            BoxShadow(
                              color: Color(0x0A000000),
                              blurRadius: 10,
                              offset: Offset(0, 3),
                            ),
                          ],
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                Text(
                                  isDe ? 'Kennzahlen' : 'Key Figures',
                                  style: const TextStyle(
                                    color: AppColors.textPrimary,
                                    fontSize: 14.5,
                                    fontWeight: FontWeight.w900,
                                  ),
                                ),
                                Container(
                                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                                  decoration: BoxDecoration(
                                    color: kf.todosOverdueTotal > 0
                                        ? const Color(0xFFFEF2F2)
                                        : AppColors.primaryLight.withValues(alpha: 0.5),
                                    borderRadius: BorderRadius.circular(8),
                                    border: Border.all(
                                      color: kf.todosOverdueTotal > 0
                                          ? const Color(0xFFFECACA)
                                          : AppColors.border,
                                    ),
                                  ),
                                  child: Text(
                                    isDe
                                        ? '${kf.todosOverdueTotal} To-dos überfällig'
                                        : '${kf.todosOverdueTotal} To-dos overdue',
                                    style: TextStyle(
                                      color: kf.todosOverdueTotal > 0
                                          ? const Color(0xFFB91C1C)
                                          : AppColors.textSecondary,
                                      fontSize: 10.5,
                                      fontWeight: FontWeight.w800,
                                    ),
                                  ),
                                ),
                              ],
                            ),
                            const SizedBox(height: 8),
                            GridView.count(
                              crossAxisCount: 2,
                              shrinkWrap: true,
                              physics: const NeverScrollableScrollPhysics(),
                              mainAxisSpacing: 6,
                              crossAxisSpacing: 6,
                              childAspectRatio: 1.9,
                              children: [
                                AdminHomeContainerWidget(
                                  count: '${kf.activeClients}',
                                  label: isDe ? 'Aktive Mandanten' : 'Active clients',
                                  subtitle: isDe ? 'Status aktiv' : 'Active',
                                  countColor: AppColors.textPrimary,
                                  accentColor: const Color(0xFF0284C7),
                                  icon: Icons.people_alt_rounded,
                                ),
                                AdminHomeContainerWidget(
                                  count: '${kf.completeClients}',
                                  label: isDe ? 'Vollständig' : 'Complete',
                                  subtitle: '100%',
                                  countColor: AppColors.textPrimary,
                                  accentColor: const Color(0xFF166534),
                                  icon: Icons.check_circle_rounded,
                                ),
                                AdminHomeContainerWidget(
                                  count: '${kf.inProgressClients}',
                                  label: isDe ? 'In Bearbeitung' : 'In progress',
                                  subtitle: '1–99%',
                                  countColor: AppColors.textPrimary,
                                  accentColor: const Color(0xFFD97706),
                                  icon: Icons.hourglass_top_rounded,
                                ),
                                AdminHomeContainerWidget(
                                  count: '${kf.openClients}',
                                  label: isDe ? 'Offen' : 'Open',
                                  subtitle: '0%',
                                  countColor: AppColors.textPrimary,
                                  accentColor: const Color(0xFF991B1B),
                                  icon: Icons.error_outline_rounded,
                                ),
                              ],
                            ),
                          ],
                        ),
                      ),
                    ),

                    // 3. Client Overview Card (Search, Filter, + New client, 10-column matrix, Red Dunning, Archive)
                    Padding(
                      padding: const EdgeInsets.fromLTRB(16, 4, 16, 24),
                      child: AdminClientsCard(
                        dossiers: _filteredClients,
                        archivedDossiers: _overview.archivedClients,
                        isDe: isDe,
                        searchQuery: _searchQuery,
                        onSearchChanged: (v) => setState(() => _searchQuery = v),
                        activeFilter: _activeFilter,
                        onFilterChanged: (f) => setState(() => _activeFilter = f),
                        onAddNewClient: () => _showNewClientDialog(isDe),
                        onReactivateTap: (d) => _handleReactivate(d, isDe),
                        onDossierTap: (d, {highlightKey}) => _openClientDetail(
                          d,
                          isDe: isDe,
                          highlightKey: highlightKey,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        );
      },
    );
  }
}

class _AnimatedLogoContainer extends StatefulWidget {
  final Widget child;

  const _AnimatedLogoContainer({required this.child});

  @override
  State<_AnimatedLogoContainer> createState() => _AnimatedLogoContainerState();
}

class _AnimatedLogoContainerState extends State<_AnimatedLogoContainer>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller;

  @override
  void initState() {
    super.initState();
    _controller = AnimationController(
      vsync: this,
      duration: const Duration(seconds: 6),
    )..repeat();
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: _controller,
      builder: (context, child) {
        return CustomPaint(
          painter: _GradientBorderPainter(
            animationValue: _controller.value,
            borderRadius: 18.0,
            borderWidth: 2.0,
          ),
          child: Padding(
            padding: const EdgeInsets.all(2.0),
            child: widget.child,
          ),
        );
      },
      child: widget.child,
    );
  }
}

class _GradientBorderPainter extends CustomPainter {
  final double animationValue;
  final double borderRadius;
  final double borderWidth;

  _GradientBorderPainter({
    required this.animationValue,
    required this.borderRadius,
    required this.borderWidth,
  });

  @override
  void paint(Canvas canvas, Size size) {
    final rect = Offset.zero & size;
    final rrect = RRect.fromRectAndRadius(rect, Radius.circular(borderRadius));

    final paint = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = borderWidth
      ..shader = SweepGradient(
        startAngle: 0.0,
        endAngle: 2 * 3.141592653589793,
        transform: GradientRotation(animationValue * 2 * 3.141592653589793),
        colors: const [
          Color(0xFF38BDF8),
          Color(0xFF34D399),
          Color(0xFFFBBF24),
          Color(0xFF38BDF8),
        ],
      ).createShader(rect);

    canvas.drawRRect(rrect, paint);
  }

  @override
  bool shouldRepaint(covariant _GradientBorderPainter oldDelegate) {
    return oldDelegate.animationValue != animationValue;
  }
}
