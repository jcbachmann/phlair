<?php

/**
 * The settings of Phlair's tools (PhlairToolSetting), for users and in
 * Global Default Settings, where the administrator sets the defaults. Below
 * a user's own settings, a button opens a new task of feedback on Phlair,
 * also for users who have no tool on (or only Phuture, which has no
 * button of its own); Phizziwig's toolbar has the same (feedback.ts).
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
    // A link, not a PHUIButtonView, which has no target: the form opens in
    // a new tab, as the toolbar's button opens it.
    $button = phutil_tag(
      'a',
      array(
        'href' => $this->newFeedbackURI(),
        'target' => '_blank',
        'rel' => 'noopener',
        'class' => 'button button-grey has-icon phlair-feedback-button',
      ),
      array(
        id(new PHUIIconView())->setIcon('fa-commenting-o'),
        phutil_tag('div', array('class' => 'phui-button-text'),
          pht('Give Feedback')),
      ));
    return $this->newBox(
      pht('Feedback'),
      phutil_tag(
        'div',
        array('class' => 'phui-box-padding-large'),
        array(
          phutil_tag(
            'p',
            array('class' => 'mmb'),
            pht(
              'Problems, questions or ideas for Phlair\'s tools: the button '.
              'opens a new task in a new tab, with the details that help.')),
          $button,
        )));
  }

  /**
   * The form for a new task of feedback, filled in as feedbackUrl() in
   * src/phizziwig/feedback.ts does: keep the two alike.
   */
  private function newFeedbackURI() {
    $viewer = $this->getViewer();
    $request = $this->getController()->getRequest();
    // The tools and options the user has on, e.g. "Phizziwig, OneDriphe".
    $tools = array_map('ucfirst', PhlairToolSetting::getEnabledTools($viewer));
    if (OneDripheSetting::isEnabledFor($viewer)) {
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
