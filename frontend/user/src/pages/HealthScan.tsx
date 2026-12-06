import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  ScanEye,
  Upload,
  Camera,
  X,
  Sparkles,
  AlertTriangle,
  ShieldCheck,
  FileText,
  Download,
  Clock,
  ArrowRight,
  Info
} from 'lucide-react';
import { Card } from '@shared';
import { Button } from '@shared';
import { Badge } from '@shared';
import { aiService } from '../services/aiService';
import { medicalService } from '../services/medicalService';
import { useToastStore } from '@shared';
import { HealthScanResult, ScanHistoryItem } from '../types';

export const HealthScan: React.FC = () => {
  const pushToast = useToastStore((s) => s.push);
  const [symptoms, setSymptoms] = useState('');
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [result, setResult] = useState<HealthScanResult | null>(null);
  const [history, setHistory] = useState<ScanHistoryItem[]>([]);
  const [savedToVault, setSavedToVault] = useState(false);

  useEffect(() => {
    aiService.getScanHistory().then(setHistory);
  }, []);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (file.size > 5 * 1024 * 1024) {
        pushToast({
          variant: 'error',
          title: 'File too large',
          message: 'Please upload an image smaller than 5MB.',
        });
        return;
      }
      setImageFile(file);
      setImagePreview(URL.createObjectURL(file));
    }
  };

  const handleClearImage = () => {
    setImageFile(null);
    setImagePreview(null);
  };

  const handleAnalyze = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!symptoms.trim() && !imageFile) {
      pushToast({
        variant: 'warning',
        title: 'Input required',
        message: 'Please enter symptom details or upload a photo for screening.',
      });
      return;
    }

    setIsAnalyzing(true);
    setResult(null);
    setSavedToVault(false);

    try {
      const res = await aiService.analyzeSymptoms({ symptoms, imageFile });
      setResult(res);
      const updatedHistory = await aiService.getScanHistory();
      setHistory(updatedHistory);
    } catch {
      pushToast({
        variant: 'error',
        title: 'Analysis failed',
        message: 'Something went wrong during screening. Please try again.',
      });
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleSaveToVault = async () => {
    if (!result) return;
    const fakeFile = new File([JSON.stringify(result, null, 2)], `AI_Scan_${Date.now()}.json`, {
      type: 'application/json',
    });
    await medicalService.uploadReport(fakeFile, `AI Scan: ${result.doshaImbalance.primary} Analysis`, 'Dermatology');
    setSavedToVault(true);
  };

  return (
    <div className="space-y-8 max-w-5xl mx-auto">
      {/* Page Header */}
      <div>
        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-surface-highlight text-forest text-xs font-semibold border border-mint/30 mb-2">
          <Sparkles className="w-3.5 h-3.5 text-teal" />
          <span>Multimodal Ayurvedic Clinical Screening</span>
        </div>
        <h1 className="text-2xl sm:text-3xl font-display font-semibold text-ink">AI Health & Symptom Scan</h1>
        <p className="text-xs sm:text-sm text-ink-muted max-w-2xl mt-1 leading-relaxed">
          Upload dermatological photos or describe wellness symptoms. Our clinical AI model evaluates root dosha imbalances according to classical Ayurvedic diagnostic criteria.
        </p>
      </div>

      {/* Safety Notice Banner */}
      <div className="p-4 bg-amber-50/80 border border-amber-200/80 rounded-2xl flex items-start gap-3 text-xs text-amber-900 leading-relaxed">
        <Info className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
        <div>
          <span className="font-semibold">Preventive Wellness Notice:</span> This AI analysis provides educational insight into bio-energy dosha imbalances. It is not an acute emergency medical diagnosis. For clinical disorders and customized pharmacological preparations, please consult a verified Vaidya or physician.
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Upload & Symptom Form (7 Cols) */}
        <div className="lg:col-span-7 space-y-6">
          <Card className="p-6">
            <form onSubmit={handleAnalyze} className="space-y-5">
              {/* Photo Upload Box */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-ink uppercase tracking-wider">
                  Symptom / Skin Photo (Optional)
                </label>
                {imagePreview ? (
                  <div className="relative rounded-2xl overflow-hidden border border-surface-border bg-surface-base p-2 flex items-center justify-center">
                    <img src={imagePreview} alt="Symptom Preview" className="max-h-56 rounded-xl object-contain" />
                    <button
                      type="button"
                      onClick={handleClearImage}
                      className="absolute top-4 right-4 p-1.5 bg-ink/75 text-white rounded-full hover:bg-ink transition-colors"
                      title="Remove image"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                  <label className="border-2 border-dashed border-surface-border rounded-2xl p-6 flex flex-col items-center justify-center text-center cursor-pointer hover:bg-surface-base transition-colors bg-white">
                    <Upload className="w-8 h-8 text-teal mb-2" />
                    <span className="text-xs font-semibold text-ink">Upload Photo or Click to Browse</span>
                    <span className="text-[10px] text-ink-muted mt-1">JPG, PNG up to 5MB (Skin redness, eye/tongue photo, rash)</span>
                    <input type="file" accept="image/*" onChange={handleFileChange} className="hidden" />
                  </label>
                )}
              </div>

              {/* Symptom Text Input */}
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-ink uppercase tracking-wider">
                  Describe Symptoms & Sensation
                </label>
                <textarea
                  rows={4}
                  value={symptoms}
                  onChange={(e) => setSymptoms(e.target.value)}
                  placeholder="e.g. Mild burning sensation on forearm, dryness after shower, aggravated by spicy food and afternoon sun..."
                  className="w-full rounded-xl border border-surface-border bg-surface-base p-3 text-xs text-ink placeholder-ink-muted/70 focus:outline-none focus:border-teal focus:ring-1 focus:ring-teal shadow-earth-sm transition-colors"
                />
              </div>

              <Button type="submit" size="lg" isLoading={isAnalyzing} className="w-full" leftIcon={<ScanEye className="w-4 h-4 text-mint-light" />}>
                {isAnalyzing ? 'Evaluating Bio-Dosha Resonance...' : 'Analyze Health & Symptoms'}
              </Button>
            </form>
          </Card>

          {/* Analysis Results Display */}
          {result && (
            <Card className="p-6 space-y-5 border-forest/30 bg-white shadow-earth-md animate-in fade-in">
              <div className="flex items-center justify-between pb-3 border-b border-surface-border">
                <div className="flex items-center gap-2">
                  <Badge variant={result.doshaImbalance.primary.toLowerCase() as any}>
                    {result.doshaImbalance.primary} Imbalance
                  </Badge>
                  <span className="text-xs text-ink-muted font-medium">Confidence: {result.confidenceScore}%</span>
                </div>
                <Badge variant="neutral">{result.urgencyLevel}</Badge>
              </div>

              <div className="space-y-2">
                <h3 className="text-sm font-semibold text-ink">Condition Evaluation</h3>
                <p className="text-xs text-ink-muted leading-relaxed">{result.conditionAssessment}</p>
              </div>

              {/* Herbal Recommendations */}
              <div className="space-y-2">
                <h4 className="text-xs font-semibold text-forest uppercase tracking-wider">Beneficial Ayurvedic Herbs</h4>
                <div className="flex flex-wrap gap-2">
                  {result.recommendations.herbs.map((h) => (
                    <span key={h} className="px-2.5 py-1 rounded-lg bg-surface-highlight text-forest text-xs font-medium border border-mint/30">
                      {h}
                    </span>
                  ))}
                </div>
              </div>

              {/* Lifestyle Guidance */}
              <div className="space-y-1.5">
                <h4 className="text-xs font-semibold text-forest uppercase tracking-wider">Lifestyle Adjustments</h4>
                <ul className="list-disc list-inside text-xs text-ink-muted space-y-1">
                  {result.recommendations.lifestyleTips.map((tip, idx) => (
                    <li key={idx}>{tip}</li>
                  ))}
                </ul>
              </div>

              {/* Action Buttons */}
              <div className="pt-4 border-t border-surface-border flex flex-wrap items-center justify-between gap-3">
                <Button
                  size="sm"
                  variant={savedToVault ? 'secondary' : 'outline'}
                  onClick={handleSaveToVault}
                  disabled={savedToVault}
                  leftIcon={<ShieldCheck className="w-4 h-4" />}
                >
                  {savedToVault ? 'Encrypted & Saved to Vault' : 'Save to Medical Vault'}
                </Button>

                <Link to="/doctors">
                  <Button size="sm" variant="primary" rightIcon={<ArrowRight className="w-3.5 h-3.5 ml-1" />}>
                    Consult a Vaidya
                  </Button>
                </Link>
              </div>
            </Card>
          )}
        </div>

        {/* Scan History (5 Cols) */}
        <div className="lg:col-span-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-ink">Previous Screenings</h3>
            <span className="text-xs text-ink-muted">{history.length} records</span>
          </div>

          <div className="space-y-3">
            {history.length === 0 && (
              <Card className="p-6 text-center bg-white">
                <FileText className="w-8 h-8 text-ink-muted/50 mx-auto mb-2" />
                <p className="text-xs font-semibold text-ink">No screenings yet</p>
                <p className="text-[11px] text-ink-muted mt-1">Your completed AI scans will appear here.</p>
              </Card>
            )}
            {history.map((item) => (
              <Card key={item.id} className="p-4 space-y-2 bg-white">
                <div className="flex items-center justify-between">
                  <Badge variant={item.dosha.toLowerCase() as any} size="sm">{item.dosha}</Badge>
                  <span className="text-[10px] text-ink-muted flex items-center gap-1">
                    <Clock className="w-3 h-3 text-teal" />
                    {item.date}
                  </span>
                </div>
                <p className="text-xs font-semibold text-ink">{item.condition}</p>
                <p className="text-[11px] text-ink-muted line-clamp-2">{item.summary}</p>
              </Card>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
