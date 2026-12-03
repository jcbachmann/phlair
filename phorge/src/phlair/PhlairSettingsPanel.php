<?php

/**
 * The settings of Phlair's tools (PhlairToolSetting), for users and in
 * Global Default Settings, where the administrator sets the defaults. Only
 * on a user's own settings page, a box below them opens a new task of
 * feedback on Phlair, also for users who have no tool on (or only Phuture,
 * which has no button of its own); Phizziwig's toolbar has the same
 * (feedback.ts). Its button opens the form in the same tab, as Phorge's
 * buttons and links on settings pages do.
 */
final class PhlairSettingsPanel
  extends PhabricatorEditEngineSettingsPanel {

  const PANELKEY = 'phlair';

  public function getPanelName() {
    return pht('Phlair');
  }

  public function getPanelMenuIcon() {
    return 'fa-magic';
  }

  public function getPanelGroupKey() {
    return PhabricatorSettingsApplicationsPanelGroup::PANELGROUPKEY;
  }

  public function isTemplatePanel() {
    return true;
  }

  public function newSettingsPanelEditFormTailContent(
    PhabricatorEditEnginePageState $state) {
    $viewer = $this->getViewer();
    $user = $this->getUser();
    if (!$user || $user->getPHID() !== $viewer->getPHID()) {
      return null;
    }
    // Phorge's parts for a box with an action: the button in its header, the
    // text in a property list (which gives it the box's padding).
    $button = id(new PHUIButtonView())
      ->setTag('a')
      ->setText(pht('Give Feedback'))
      ->setIcon('fa-commenting-o')
      ->setHref($this->newFeedbackURI())
      // Its name on phones, where Phorge hides the text of header buttons.
      ->setTitle(pht('Give Feedback'));
    $text = id(new PHUIPropertyListView())
      ->addTextContent(
        pht(
          'Problems, questions or ideas for Phlair? The button opens a new '.
          'task for them, filled in with the version of Phlair, the tools '.
          'you have on and your browser.'));
    return $this->newBox(pht('Feedback'), $text, array($button));
  }

  /**
   * The form for a new task of feedback, filled in as feedbackUrl() in
   * src/phizziwig/feedback.ts does: keep the two alike.
   */
  private function newFeedbackURI() {
    $viewer = $this->getViewer();
    $request = $this->getController()->getRequest();
    // The tools and options the user has on, e.g. "Phizziwig, OneDriphe"
    // (OneDriphe works only with Phizziwig, as in the script).
    $keys = PhlairToolSetting::getEnabledTools($viewer);
    $tools = array_map('ucfirst', $keys);
    $phizziwig = in_array(PhizziwigSetting::SETTINGKEY, $keys, true);
    if ($phizziwig && OneDripheSetting::isEnabledFor($viewer)) {
      $tools[] = 'OneDriphe';
    }
    $description = implode(
      "\n",
      array(
        '//What did you do, what happened, and what did you expect? Or '.
        'what would you like Phlair to do?//',
        '',
        '',
        '',
        '//Screenshots help: paste them here.//',
        '',
        '== Details ==',
        '',
        '- Phlair: '.self::getBuildLabel().' (phorge)',
        '- Tools: '.($tools ? implode(', ', $tools) : 'none'),
        '- Page: '.PhabricatorEnv::getURI($this->getPanelURI()),
        '- Browser: '.$request->getHTTPHeader('User-Agent'),
      ));
    $uri = id(new PhutilURI('/maniphest/task/edit/form/default/'))
      ->replaceQueryParam('title', 'Phlair feedback: ')
      ->replaceQueryParam('description', $description);
    $project = PhabricatorEnv::getEnvConfig(
      PhlairConfigOptions::FEEDBACK_PROJECT);
    if (phutil_nonempty_string($project)) {
      $uri->replaceQueryParam('projects', $project);
    }
    return (string)$uri;
  }

  /** The version of the script, from its first lines (build.mjs). */
  private static function getBuildLabel() {
    $root = dirname(phutil_get_library_root('phlair'));
    $head = file_get_contents($root.'/rsrc/phlair.js', false, null, 0, 512);
    $matches = null;
    $label = '(^ \* Phlair (.+?), built by)m';
    if ($head && preg_match($label, $head, $matches)) {
      return $matches[1];
    }
    return pht('unknown');
  }

}
